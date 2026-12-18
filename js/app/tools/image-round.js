/* 工具：本地图片圆角合成器（支持多图批处理 / Ctrl+V / 拖拽） */
import { escapeHtml } from '../../shared/url-utils.js';
import { icon } from '../../shared/svg-icons.js';
import { state } from '../state.js';
import { canvasToBlob, triggerBlobDownload } from '../zip-store.js';
import {
  batchExportRadiusImages,
  loadImageFilesToActiveTool,
  previewRadiusImage,
  renderRadiusBatchBar
} from './shared.js';

export const title = '本地图片圆角合成器 (支持多图批处理 / Ctrl+V / 拖拽)';

export function mount(container, ctx) {
  container.innerHTML = `
    <div data-tool-root class="space-y-3 text-xs">
      <input type="file" id="radiusFileInput" accept="image/*" multiple class="tool-file-input">
      <div id="radiusBatchBar" class="hidden p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 space-y-2"></div>
      <div class="flex items-center gap-3">
        <span class="font-semibold shrink-0">圆角半径:</span>
        <input type="range" id="radiusSlider" data-lg-slider min="0" max="200" value="${escapeHtml(ctx.toolSessionCache.radiusVal)}" class="flex-1 accent-indigo-600">
        <span id="radiusValLabel" class="font-mono font-bold theme-text w-12 text-right">${escapeHtml(ctx.toolSessionCache.radiusVal)}px</span>
      </div>
      <div data-img-dropzone="radius" class="flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-900/90 rounded-2xl p-4 border-2 border-dashed border-slate-300 dark:border-slate-700 transition">
        <canvas id="radiusCanvas" class="max-h-56 max-w-full rounded shadow-sm"></canvas>
        <div class="text-[11px] text-slate-400 mt-2">${icon('lightbulb')} 支持一次性拖入多张图片，或按 Ctrl+V 追加剪贴板截图</div>
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" id="radiusClearBtn" data-tool-btn="radius-clear" class="hidden px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-semibold">清空队列</button>
        <button type="button" data-tool-btn="radius-download" class="px-4 py-2 rounded-xl theme-solid-bg text-white text-xs font-semibold">${icon('save')} 导出当前 PNG</button>
        <button type="button" id="radiusBatchExportBtn" data-tool-btn="radius-download-all" class="hidden px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">${icon('package')} 打包导出 ZIP</button>
      </div>
    </div>`;

  const root = container.firstElementChild;

  root.addEventListener('input', e => {
    if (e.target.id === 'radiusSlider') previewRadiusImage();
  });

  root.addEventListener('change', e => {
    if (e.target.id === 'radiusFileInput' && e.target.files?.length) {
      loadImageFilesToActiveTool(e.target.files, 'radius');
      e.target.value = '';
    }
  });

  root.addEventListener('click', e => {
    const batchSel = e.target.closest('[data-batch-select]');
    if (batchSel) {
      state.radiusActiveIdx = parseInt(batchSel.getAttribute('data-batch-idx'), 10);
      renderRadiusBatchBar();
      previewRadiusImage();
      return;
    }
    const batchRem = e.target.closest('[data-batch-remove]');
    if (batchRem) {
      const idx = parseInt(batchRem.getAttribute('data-batch-idx'), 10);
      state.radiusBatchItems.splice(idx, 1);
      state.radiusActiveIdx = Math.max(0, Math.min(state.radiusActiveIdx, state.radiusBatchItems.length - 1));
      renderRadiusBatchBar();
      previewRadiusImage();
      return;
    }
    const btn = e.target.closest('[data-tool-btn]');
    if (!btn) return;
    const act = btn.getAttribute('data-tool-btn');
    if (act === 'radius-clear') {
      state.radiusBatchItems = [];
      state.radiusActiveIdx = 0;
      renderRadiusBatchBar();
      previewRadiusImage();
    } else if (act === 'radius-download') {
      const c = document.getElementById('radiusCanvas');
      const cur = state.radiusBatchItems[state.radiusActiveIdx];
      if (!c || !cur) { ctx.showToast('💡 请先选择或粘贴图片'); return; }
      canvasToBlob(c, 'image/png').then(blob => triggerBlobDownload(blob, `${cur.name}_rounded.png`)).catch(() => {});
    } else if (act === 'radius-download-all') {
      batchExportRadiusImages();
    }
  });

  renderRadiusBatchBar();
  previewRadiusImage();
}
