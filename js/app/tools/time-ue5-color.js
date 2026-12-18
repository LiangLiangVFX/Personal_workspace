/* 工具：时间戳 & UE5 Shader 颜色转换 */
import { escapeHtml } from '../../shared/url-utils.js';
import { icon } from '../../shared/svg-icons.js';

export const title = '时间戳 & UE5 Shader 颜色转换器';

function convertTimestamp(ctx) {
  const raw = document.getElementById('tsInput')?.value.trim() || '';
  ctx.toolSessionCache.ts = raw;
  const out = document.getElementById('tsOutput');
  if (!out) return;
  if (!raw) { out.textContent = ''; return; }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    out.innerHTML = `${icon('warning')} 请输入有效数字时间戳`;
    return;
  }
  const ms = Math.abs(num) < 1e11 ? num * 1000 : num;
  const d = new Date(ms);
  out.innerHTML = Number.isNaN(d.getTime()) ? `${icon('warning')} 超出有效日期范围` : escapeHtml(d.toLocaleString());
}

function syncColorHex(val, ctx) {
  const hex = val.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
  ctx.toolSessionCache.hex = hex;
  const cp = document.getElementById('colorPicker');
  const hi = document.getElementById('hexInput');
  if (cp) cp.value = hex;
  if (hi) hi.value = hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const ro = document.getElementById('rgbOutput');
  const uo = document.getElementById('ueFloatOutput');
  if (ro) ro.textContent = `rgb(${r}, ${g}, ${b})`;
  if (uo) uo.textContent = `UE Linear Vector3: (R=${(r / 255).toFixed(3)}, G=${(g / 255).toFixed(3)}, B=${(b / 255).toFixed(3)})`;
}

export function mount(container, ctx) {
  const nowUnix = Math.floor(Date.now() / 1000);
  const initTs = ctx.toolSessionCache.ts || String(nowUnix);
  const initHex = ctx.toolSessionCache.hex || '#6366f1';
  container.innerHTML = `
    <div data-tool-root class="space-y-4 text-xs">
      <div class="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2">
        <div class="font-bold">1. Unix 时间戳转换 (当前: <span class="font-mono theme-text">${nowUnix}</span>)</div>
        <div class="flex gap-2">
          <input type="text" id="tsInput" value="${escapeHtml(initTs)}" class="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
          <button type="button" data-tool-btn="ts-convert" class="px-3.5 py-2 rounded-lg theme-solid-bg text-white font-semibold">转换</button>
        </div>
        <div id="tsOutput" class="font-mono text-emerald-500 font-semibold"></div>
      </div>
      <div class="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2">
        <div class="font-bold">2. HEX 颜色转 RGB &amp; UE5 Material 线性浮点 (0.0 ~ 1.0)</div>
        <div class="flex items-center gap-2">
          <input type="color" id="colorPicker" value="${escapeHtml(initHex)}" class="w-10 h-9 rounded cursor-pointer bg-transparent">
          <input type="text" id="hexInput" value="${escapeHtml(initHex)}" class="w-28 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
          <span id="rgbOutput" class="font-mono text-slate-600 dark:text-slate-300"></span>
        </div>
        <div id="ueFloatOutput" class="p-2 rounded-lg bg-slate-200/70 dark:bg-slate-900 font-mono theme-text"></div>
      </div>
    </div>`;

  const root = container.firstElementChild;
  root.addEventListener('input', e => {
    if (e.target.id === 'tsInput') ctx.toolSessionCache.ts = e.target.value;
    else if (e.target.id === 'colorPicker' || e.target.id === 'hexInput') syncColorHex(e.target.value, ctx);
  });
  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-tool-btn]');
    if (btn && btn.getAttribute('data-tool-btn') === 'ts-convert') convertTimestamp(ctx);
  });

  convertTimestamp(ctx);
  syncColorHex(initHex, ctx);
}
