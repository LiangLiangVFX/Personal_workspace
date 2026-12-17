/* 工具：CG 帧率时间码 & 画幅分辨率计算器 */
import { escapeHtml } from '../../shared/url-utils.js';

export const title = '🎬 CG 帧率时间码 & 画幅分辨率计算器';

function calcCgFramesToTc(ctx) {
  const fpsVal = document.getElementById('cgFps')?.value || '30';
  const fVal = document.getElementById('cgFramesInput')?.value ?? '0';
  ctx.toolSessionCache.cgFps = fpsVal;
  ctx.toolSessionCache.cgFrames = fVal;
  const parsedFps = parseInt(fpsVal, 10);
  const fps = Math.max(1, Number.isFinite(parsedFps) ? parsedFps : 30);
  const parsedF = parseInt(fVal, 10);
  const f = Math.max(0, Number.isFinite(parsedF) ? parsedF : 0);
  const pad = n => String(n).padStart(2, '0');
  const ts = Math.floor(f / fps);
  const out = document.getElementById('cgTcOutput');
  if (out) out.textContent = `${pad(Math.floor(ts / 3600))}:${pad(Math.floor(ts / 60) % 60)}:${pad(ts % 60)}:${pad(f % fps)} (${(f / fps).toFixed(2)}s)`;
}

function calcCgResolution(ctx) {
  const ratioVal = document.getElementById('cgRatio')?.value || '16:9';
  const wVal = document.getElementById('cgWidthInput')?.value ?? '';
  ctx.toolSessionCache.cgRatio = ratioVal;
  ctx.toolSessionCache.cgWidth = wVal;
  const [rw, rh] = ratioVal.split(':').map(Number);
  const parsedW = parseInt(wVal, 10);
  const out = document.getElementById('cgResOutput');
  if (!out) return;
  if (!Number.isFinite(parsedW) || parsedW <= 0) {
    out.textContent = '-- × -- px';
    return;
  }
  out.textContent = `${parsedW} × ${Math.round((parsedW * rh) / rw)} px`;
}

export function mount(container, ctx) {
  container.innerHTML = `
    <div data-tool-root class="space-y-4 text-xs">
      <div class="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2.5">
        <div class="font-bold">1. 动画总帧数 (Frames) ⇄ 时间码 (HH:MM:SS:FF)</div>
        <div class="grid grid-cols-3 gap-2">
          <div>
            <label class="block text-slate-400 mb-1">帧率 (FPS)</label>
            <select id="cgFps" class="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
              <option value="24">24 FPS</option><option value="25">25 FPS</option><option value="30">30 FPS</option><option value="60">60 FPS</option><option value="120">120 FPS</option>
            </select>
          </div>
          <div>
            <label class="block text-slate-400 mb-1">总帧数</label>
            <input type="number" id="cgFramesInput" value="${escapeHtml(ctx.toolSessionCache.cgFrames)}" class="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
          </div>
          <div>
            <label class="block text-slate-400 mb-1">时间码 &amp; 秒数</label>
            <div id="cgTcOutput" class="px-3 py-2 rounded-lg bg-indigo-500/10 border border-indigo-500/30 font-mono font-bold theme-text"></div>
          </div>
        </div>
      </div>
      <div class="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2.5">
        <div class="font-bold">2. 渲染画幅比例与分辨率等比计算</div>
        <div class="grid grid-cols-3 gap-2">
          <div>
            <label class="block text-slate-400 mb-1">画幅比例</label>
            <select id="cgRatio" class="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
              <option value="16:9">16 : 9</option><option value="21:9">21 : 9</option><option value="9:16">9 : 16</option><option value="4:3">4 : 3</option><option value="1:1">1 : 1</option>
            </select>
          </div>
          <div>
            <label class="block text-slate-400 mb-1">宽度 (px)</label>
            <input type="number" id="cgWidthInput" value="${escapeHtml(ctx.toolSessionCache.cgWidth)}" class="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
          </div>
          <div>
            <label class="block text-slate-400 mb-1">分辨率结果</label>
            <div id="cgResOutput" class="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 font-mono font-bold text-emerald-500"></div>
          </div>
        </div>
        <div class="flex flex-wrap gap-1.5 pt-1">
          <button type="button" data-cg-preset="1280" class="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 font-mono text-[11px]">720P</button>
          <button type="button" data-cg-preset="1920" class="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 font-mono text-[11px]">1080P</button>
          <button type="button" data-cg-preset="2560" class="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 font-mono text-[11px]">2K</button>
          <button type="button" data-cg-preset="3840" class="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 font-mono text-[11px]">4K</button>
        </div>
      </div>
    </div>`;

  const root = container.firstElementChild;

  root.addEventListener('input', e => {
    if (e.target.id === 'cgFramesInput') calcCgFramesToTc(ctx);
    else if (e.target.id === 'cgWidthInput') calcCgResolution(ctx);
  });

  root.addEventListener('change', e => {
    if (e.target.id === 'cgFps') calcCgFramesToTc(ctx);
    else if (e.target.id === 'cgRatio') calcCgResolution(ctx);
  });

  root.addEventListener('click', e => {
    const preset = e.target.closest('[data-cg-preset]');
    if (!preset) return;
    document.getElementById('cgWidthInput').value = preset.getAttribute('data-cg-preset');
    calcCgResolution(ctx);
  });

  document.getElementById('cgFps').value = ctx.toolSessionCache.cgFps;
  document.getElementById('cgRatio').value = ctx.toolSessionCache.cgRatio;
  calcCgFramesToTc(ctx);
  calcCgResolution(ctx);
}
