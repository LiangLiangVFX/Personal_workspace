/* 工具：本地图片格式转换 & 批量压缩 */
import { escapeHtml } from '../../shared/url-utils.js';
import { icon } from '../../shared/svg-icons.js';
import { state } from '../state.js';
import { canvasToBlob, triggerBlobDownload } from '../zip-store.js';
import {
  batchExportConvertedImages,
  drawConvertedImageToCanvas,
  loadImageFilesToActiveTool,
  renderConvBatchBar,
  updateConvertedPreview
} from './shared.js';

export const title = '本地图片格式转换 & 批量压缩 (支持多图批处理 / Ctrl+V / 拖拽)';

export function mount(container, ctx) {
  container.innerHTML = `
    <div data-tool-root class="space-y-3.5 text-xs">
      <input type="file" id="convFileInput" accept="image/*" multiple class="tool-file-input">
      <div id="convBatchBar" class="hidden p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 space-y-2"></div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div>
          <label class="block text-slate-400 mb-1">输出格式</label>
          <select id="convFormat" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <option value="image/png">PNG (无损透明)</option>
            <option value="image/jpeg">JPG (通用小体积)</option>
            <option value="image/webp">WebP (高压缩比)</option>
          </select>
        </div>
        <div>
          <label class="block text-slate-400 mb-1">等比缩放</label>
          <select id="convScale" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <option value="1">100% 原图</option><option value="0.75">75%</option><option value="0.5">50%</option><option value="0.25">25%</option>
          </select>
        </div>
        <div>
          <label class="block text-slate-400 mb-1">画质: <span id="convQualityLabel" class="font-mono theme-text">${escapeHtml(ctx.toolSessionCache.convQuality)}%</span></label>
          <input type="range" id="convQuality" data-lg-slider min="10" max="100" value="${escapeHtml(ctx.toolSessionCache.convQuality)}" class="w-full accent-indigo-600 mt-2">
        </div>
      </div>
      <div id="convInfoBadge" class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 font-mono text-slate-500 text-center">支持一次拖入多张图片批量转 WebP / 压缩，或按 Ctrl+V 粘贴截图</div>
      <div data-img-dropzone="converter" class="flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-900/90 rounded-2xl p-3 border-2 border-dashed border-slate-300 dark:border-slate-700 transition">
        <canvas id="convCanvas" class="max-h-48 max-w-full rounded shadow-sm"></canvas>
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" id="convClearBtn" data-tool-btn="conv-clear" class="hidden px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-semibold">清空队列</button>
        <button type="button" data-tool-btn="conv-download" class="px-4 py-2 rounded-xl theme-solid-bg text-white font-semibold">${icon('save')} 导出当前图片</button>
        <button type="button" id="convBatchExportBtn" data-tool-btn="conv-download-all" class="hidden px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">${icon('package')} 打包导出 ZIP</button>
      </div>
    </div>`;

  const root = container.firstElementChild;

  root.addEventListener('input', e => {
    if (e.target.id === 'convQuality') updateConvertedPreview(true);
  });

  root.addEventListener('change', e => {
    const id = e.target.id;
    if (id === 'convFileInput' && e.target.files?.length) {
      loadImageFilesToActiveTool(e.target.files, 'converter');
      e.target.value = '';
    } else if (id === 'convFormat' || id === 'convScale') {
      updateConvertedPreview();
    }
  });

  root.addEventListener('click', e => {
    const batchSel = e.target.closest('[data-batch-select]');
    if (batchSel) {
      state.convActiveIdx = parseInt(batchSel.getAttribute('data-batch-idx'), 10);
      renderConvBatchBar();
      updateConvertedPreview();
      return;
    }
    const batchRem = e.target.closest('[data-batch-remove]');
    if (batchRem) {
      const idx = parseInt(batchRem.getAttribute('data-batch-idx'), 10);
      state.convBatchItems.splice(idx, 1);
      state.convActiveIdx = Math.max(0, Math.min(state.convActiveIdx, state.convBatchItems.length - 1));
      renderConvBatchBar();
      updateConvertedPreview();
      return;
    }
    const btn = e.target.closest('[data-tool-btn]');
    if (!btn) return;
    const act = btn.getAttribute('data-tool-btn');
    if (act === 'conv-clear') {
      state.convBatchItems = [];
      state.convActiveIdx = 0;
      renderConvBatchBar();
      updateConvertedPreview();
    } else if (act === 'conv-download') {
      const cur = state.convBatchItems[state.convActiveIdx];
      if (!cur) { ctx.showToast('💡 请先选择或粘贴图片'); return; }
      const c = document.getElementById('convCanvas');
      const fmt = ctx.toolSessionCache.convFormat;
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[fmt] || 'jpg';
      const scale = parseFloat(ctx.toolSessionCache.convScale || '1');
      const w = Math.max(1, Math.round(cur.img.width * scale));
      const h = Math.max(1, Math.round(cur.img.height * scale));
      drawConvertedImageToCanvas(c, cur.img, w, h, fmt);
      canvasToBlob(c, fmt, parseInt(ctx.toolSessionCache.convQuality, 10) / 100)
        .then(blob => triggerBlobDownload(blob, `${cur.name}.${ext}`))
        .catch(() => {});
    } else if (act === 'conv-download-all') {
      batchExportConvertedImages();
    }
  });

  document.getElementById('convFormat').value = ctx.toolSessionCache.convFormat;
  document.getElementById('convScale').value = ctx.toolSessionCache.convScale;
  renderConvBatchBar();
  updateConvertedPreview();
}
