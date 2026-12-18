/* ==========================================================================
   全局命令面板（Ctrl/Cmd + K）
   聚合：书签（加权 + 拼音）/ 本地工具 / 快捷指令（> 前缀）/ 站内无结果时外部引擎兜底
   ========================================================================== */

import { SEARCH_ENGINES } from '../shared/constants.js';
import { escapeHtml } from '../shared/url-utils.js';
import { state } from './state.js';
import { searchBookmarksWeighted, searchBuiltinTools } from './search.js';
import { icon } from '../shared/svg-icons.js';

export const COMMANDS = [
  { id: 'theme', title: '切换深色 / 浅色主题', keywords: 'dark light 暗色 深色 浅色 主题 theme' },
  { id: 'sync-push', title: '立即上传到云端 Gist', keywords: '同步 上传 云端 sync push upload' },
  { id: 'sync-pull', title: '从云端拉取最新数据', keywords: '同步 拉取 云端 sync pull download' },
  { id: 'export', title: '导出 JSON 备份', keywords: '导出 备份 export backup json' },
  { id: 'dead-links', title: '打开数据中心并开始死链体检', keywords: '死链 体检 检测 dead link check' },
  { id: 'data-center', title: '打开数据中心', keywords: '数据中心 同步 备份 data center' },
  { id: 'edit-mode', title: '切换管理模式（拖拽排序）', keywords: '管理 编辑 拖拽 edit mode' },
  { id: 'right-panel', title: '收起 / 展开右侧仪表盘', keywords: '右栏 面板 仪表盘 panel' }
];

/** 纯函数：根据输入构造命令面板结果（便于单测） */
export function buildPaletteResults(raw, { currentEngine } = {}) {
  const q = String(raw || '').trim();
  const lower = q.toLowerCase();
  const out = [];
  const fallbackInfo = engineKey => {
    const engine = engineKey !== 'local' && SEARCH_ENGINES[engineKey] ? engineKey : 'google';
    return { engine, name: SEARCH_ENGINES[engine].name, url: SEARCH_ENGINES[engine].url, query: q };
  };

  if (q.startsWith('>')) {
    const kw = q.slice(1).trim().toLowerCase();
    COMMANDS.forEach(cmd => {
      if (!kw || cmd.title.toLowerCase().includes(kw) || cmd.keywords.includes(kw)) {
        out.push({ type: 'command', id: cmd.id, title: cmd.title, subtitle: '快捷指令', icon: 'bolt' });
      }
    });
    return { items: out.slice(0, 10), fallback: null };
  }

  if (!q) {
    COMMANDS.forEach(cmd => out.push({ type: 'command', id: cmd.id, title: cmd.title, subtitle: '快捷指令', icon: 'bolt' }));
    return { items: out.slice(0, 8), fallback: null };
  }

  const tokens = lower.split(/\s+/).filter(Boolean);
  const matchedBms = searchBookmarksWeighted(lower).slice(0, 6);
  matchedBms.forEach(bm => {
    out.push({ type: 'bookmark', id: bm.id, title: bm.title || bm.url, subtitle: bm.url, icon: 'bookmark', url: bm.url });
  });
  const matchedTools = searchBuiltinTools(tokens).slice(0, 4);
  matchedTools.forEach(tool => {
    out.push({ type: 'tool', id: tool.type, title: tool.title, subtitle: tool.desc, icon: tool.icon });
  });

  const fallback = out.length === 0 ? fallbackInfo(currentEngine || 'google') : null;
  return { items: out.slice(0, 10), fallback };
}

export function createCommandPalette({ onCommand, onOpenBookmark, onOpenTool } = {}) {
  const overlay = document.getElementById('commandPalette');
  const input = document.getElementById('cpInput');
  const resultsEl = document.getElementById('cpResults');
  const hintEl = document.getElementById('cpHint');
  let items = [];
  let activeIdx = 0;

  const isOpen = () => !!overlay && !overlay.classList.contains('hidden');

  const close = () => {
    overlay?.classList.add('hidden');
    items = [];
    activeIdx = 0;
    if (input) input.value = '';
  };

  const execute = idx => {
    const it = items[idx];
    if (!it) return;
    close();
    if (it.type === 'command') onCommand?.(it.id);
    else if (it.type === 'bookmark') onOpenBookmark?.(it.id, it.url);
    else if (it.type === 'tool') onOpenTool?.(it.id);
    else if (it.type === 'fallback' && it.fallback) {
      window.open(it.fallback.url + encodeURIComponent(it.fallback.query), '_blank', 'noopener,noreferrer');
    }
  };

  const render = () => {
    if (!resultsEl) return;
    const { items: list, fallback } = buildPaletteResults(input?.value || '', {
      bookmarks: state.bookmarks,
      recentVisits: state.recentVisits,
      currentEngine: state.currentEngine
    });
    items = fallback
      ? [{ type: 'fallback', title: `按 Enter 使用 ${fallback.name} 搜索 "${fallback.query}"`, subtitle: '站内无匹配结果', icon: 'globe', fallback }]
      : list;
    activeIdx = Math.min(Math.max(0, activeIdx), Math.max(0, items.length - 1));

    if (items.length === 0) {
      resultsEl.innerHTML = `<div class="p-4 text-center text-slate-400 text-xs">未找到匹配项，可输入 &gt; 查看快捷指令</div>`;
    } else {
      const typeLabel = { bookmark: '书签', tool: '工具', command: '指令', fallback: '搜索' };
      resultsEl.innerHTML = items.map((it, idx) => `
        <button type="button" data-cp-index="${idx}" class="w-full text-left px-3 py-2 rounded-xl flex items-center gap-2.5 transition border ${idx === activeIdx ? 'theme-badge border-indigo-500/40' : 'border-transparent hover:bg-slate-200/60 dark:hover:bg-slate-800/70'}">
          <span class="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-slate-500 dark:text-slate-400">${icon(it.icon || 'circle')}</span>
          <span class="min-w-0 flex-1">
            <span class="block truncate font-semibold">${escapeHtml(it.title)}</span>
            <span class="block truncate text-[10px] text-slate-400">${escapeHtml(it.subtitle || '')}</span>
          </span>
          <span class="text-[10px] font-mono text-slate-400 shrink-0">${typeLabel[it.type] || ''}</span>
        </button>
      `).join('');
    }
    if (hintEl) hintEl.textContent = items.length > 0 ? `${items.length} 项结果` : '';
  };

  const open = () => {
    if (!overlay || !input) return;
    overlay.classList.remove('hidden');
    input.value = '';
    activeIdx = 0;
    render();
    // 同步聚焦，避免打开后的第一个按键被吞掉
    input.focus({ preventScroll: true });
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => { if (isOpen() && document.activeElement !== input) input.focus({ preventScroll: true }); });
    }
  };

  input?.addEventListener('input', () => {
    activeIdx = 0;
    render();
  });

  input?.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) {
        activeIdx = (activeIdx + 1) % items.length;
        render();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) {
        activeIdx = (activeIdx - 1 + items.length) % items.length;
        render();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(activeIdx);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  });

  resultsEl?.addEventListener('click', e => {
    const btn = e.target.closest('[data-cp-index]');
    if (btn) execute(parseInt(btn.getAttribute('data-cp-index'), 10));
  });

  overlay?.addEventListener('click', e => {
    if (e.target === overlay) close();
  });

  return { open, close, isOpen };
}
