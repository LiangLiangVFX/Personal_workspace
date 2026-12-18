/* 工具：图片吸管取色 & 主色聚类调色板 */
import { escapeHtml } from '../../shared/url-utils.js';
import { state } from '../state.js';
import { loadImageFilesToActiveTool } from './shared.js';
import { icon } from '../../shared/svg-icons.js';

export const title = '图片吸管取色 & 主色聚类调色板 (支持 Ctrl+V 贴图 / 拖拽)';

function extractDominantPalette(ctx, width, height, count = 6) {
  const { data } = ctx.getImageData(0, 0, width, height);
  const totalPixels = width * height;
  const stride = Math.max(1, Math.floor(totalPixels / 8000));
  const buckets = new Map();

  for (let p = 0; p < totalPixels; p += stride) {
    const i = p * 4;
    if (data[i + 3] < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    let bkt = buckets.get(key);
    if (!bkt) { bkt = { r: 0, g: 0, b: 0, n: 0 }; buckets.set(key, bkt); }
    bkt.r += r; bkt.g += g; bkt.b += b; bkt.n++;
  }

  const sorted = Array.from(buckets.values())
    .map(b => ({ r: Math.round(b.r / b.n), g: Math.round(b.g / b.n), b: Math.round(b.b / b.n), n: b.n }))
    .sort((a, b) => b.n - a.n);

  const picked = [];
  const tryPick = minDistSq => {
    for (const c of sorted) {
      if (picked.length >= count) break;
      const farEnough = picked.every(p => {
        const dr = p.r - c.r, dg = p.g - c.g, db = p.b - c.b;
        return (dr * dr + dg * dg + db * db) >= minDistSq;
      });
      if (farEnough) picked.push(c);
    }
  };

  tryPick(52 * 52);
  if (picked.length < count) tryPick(28 * 28);
  if (picked.length < count) tryPick(0);

  return picked.map(c => '#' + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase());
}

export function drawPaletteImg(img) {
  const canvas = document.getElementById('paletteCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const scale = Math.min(1, 600 / Math.max(img.width, img.height));
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const swatches = extractDominantPalette(ctx, canvas.width, canvas.height, 6);
  const el = document.getElementById('extractedSwatches');
  if (el) {
    el.innerHTML = swatches.map(hex => `
      <button type="button" data-copy-hex="${escapeHtml(hex)}" class="p-2 rounded-xl border border-slate-200/60 dark:border-slate-700 flex flex-col items-center gap-1 hover:scale-105 transition">
        <span class="w-full h-7 rounded-lg shadow-inner" style="background:${escapeHtml(hex)}"></span>
        <span class="font-mono text-[10px]">${escapeHtml(hex)}</span>
      </button>
    `).join('');
  }
}

export function mount(container, ctx) {
  container.innerHTML = `
    <div data-tool-root class="space-y-3 text-xs">
      <input type="file" id="paletteFileInput" accept="image/*" class="tool-file-input">
      <div data-img-dropzone="palette" class="flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-900/90 rounded-2xl p-3 border-2 border-dashed border-slate-300 dark:border-slate-700 overflow-hidden transition">
        <canvas id="paletteCanvas" class="max-h-56 max-w-full rounded cursor-crosshair shadow-sm"></canvas>
        <div class="text-[11px] text-slate-400 mt-2">${icon('lightbulb')} 截完参考图后直接 Ctrl+V 粘贴或拖入图片，点击画布任意像素取色</div>
      </div>
      <div class="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2.5">
          <span id="pickedColorPreview" class="w-7 h-7 rounded-lg border border-white/30 shadow" style="background:${escapeHtml(ctx.toolSessionCache.pickedHex)}"></span>
          <div>
            <div id="pickedHexText" class="font-mono font-bold">${escapeHtml(ctx.toolSessionCache.pickedHex)} · ${escapeHtml(ctx.toolSessionCache.pickedRgb)}</div>
            <div id="pickedUeText" class="font-mono text-[11px] theme-text">${escapeHtml(ctx.toolSessionCache.pickedUe)}</div>
          </div>
        </div>
        <button type="button" data-tool-btn="palette-copy" class="px-3 py-1.5 rounded-lg theme-solid-bg text-white font-semibold">复制色值</button>
      </div>
      <div id="extractedSwatches" class="grid grid-cols-6 gap-2"></div>
    </div>`;

  const root = container.firstElementChild;

  root.addEventListener('change', e => {
    if (e.target.id === 'paletteFileInput' && e.target.files?.length) {
      loadImageFilesToActiveTool(e.target.files, 'palette');
      e.target.value = '';
    }
  });

  root.addEventListener('click', e => {
    if (e.target.id === 'paletteCanvas') {
      const canvas = e.target;
      if (!canvas.width) return;
      const rect = canvas.getBoundingClientRect();
      const px = Math.min(canvas.width - 1, Math.max(0, Math.floor((e.clientX - rect.left) * (canvas.width / rect.width))));
      const py = Math.min(canvas.height - 1, Math.max(0, Math.floor((e.clientY - rect.top) * (canvas.height / rect.height))));
      const [r, g, b] = canvas.getContext('2d').getImageData(px, py, 1, 1).data;
      const hex = '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      ctx.toolSessionCache.pickedHex = hex;
      ctx.toolSessionCache.pickedRgb = `rgb(${r}, ${g}, ${b})`;
      ctx.toolSessionCache.pickedUe = `UE5 Linear: (R=${(r / 255).toFixed(3)}, G=${(g / 255).toFixed(3)}, B=${(b / 255).toFixed(3)})`;
      document.getElementById('pickedColorPreview').style.background = hex;
      document.getElementById('pickedHexText').textContent = `${hex} · ${ctx.toolSessionCache.pickedRgb}`;
      document.getElementById('pickedUeText').textContent = ctx.toolSessionCache.pickedUe;
      return;
    }
    const copyHex = e.target.closest('[data-copy-hex]');
    if (copyHex) {
      const h = copyHex.getAttribute('data-copy-hex');
      navigator.clipboard.writeText(h);
      ctx.showToast(`🎨 已复制 ${h}`);
      return;
    }
    const btn = e.target.closest('[data-tool-btn]');
    if (btn && btn.getAttribute('data-tool-btn') === 'palette-copy') {
      navigator.clipboard.writeText(ctx.toolSessionCache.pickedHex);
      ctx.showToast(`🎨 已复制 ${ctx.toolSessionCache.pickedHex}`);
    }
  });

  if (state.paletteSourceImg) drawPaletteImg(state.paletteSourceImg);
}
