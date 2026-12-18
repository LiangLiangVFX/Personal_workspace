/* ==========================================================================
   工具箱公共能力：批处理队列条、图片圆角/格式转换预览与导出、图片读取
   ========================================================================== */

import { escapeHtml } from '../../shared/url-utils.js';
import { icon } from '../../shared/svg-icons.js';
import { state, toolSessionCache } from '../state.js';
import { showToast } from '../ui-utils.js';
import {
  canvasToBlob,
  createUncompressedZipBlob,
  makeUniqueZipName,
  triggerBlobDownload
} from '../zip-store.js';

export function renderBatchChipsHtml(toolKey, items, activeIdx) {
  return `
    <div class="flex items-center justify-between text-[11px]">
      <span class="font-bold text-slate-600 dark:text-slate-300">${icon('folder-open')} 批处理队列 (${items.length} 张，点击切换预览)</span>
      <span class="text-[10px] text-slate-400">最多同时 20 张</span>
    </div>
    <div class="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
      ${items.map((item, idx) => `
        <div class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] transition ${
          idx === activeIdx
            ? 'batch-chip-active font-bold'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
        }">
          <button type="button" data-batch-select="${toolKey}" data-batch-idx="${idx}" class="truncate" style="max-width:120px">${escapeHtml(item.name)}</button>
          <button type="button" data-batch-remove="${toolKey}" data-batch-idx="${idx}" class="opacity-75 hover:opacity-100 text-[10px] px-0.5">${icon('x')}</button>
        </div>
      `).join('')}
    </div>
  `;
}

export function renderRadiusBatchBar() {
  const bar = document.getElementById('radiusBatchBar');
  const batchBtn = document.getElementById('radiusBatchExportBtn');
  const clearBtn = document.getElementById('radiusClearBtn');
  if (bar) {
    bar.classList.toggle('hidden', state.radiusBatchItems.length === 0);
    if (state.radiusBatchItems.length > 0) bar.innerHTML = renderBatchChipsHtml('radius', state.radiusBatchItems, state.radiusActiveIdx);
  }
  if (batchBtn) {
    batchBtn.classList.toggle('hidden', state.radiusBatchItems.length <= 1);
    batchBtn.innerHTML = `${icon('package')} 打包导出 ZIP (${state.radiusBatchItems.length} 张)`;
  }
  if (clearBtn) clearBtn.classList.toggle('hidden', state.radiusBatchItems.length === 0);
}

export function renderConvBatchBar() {
  const bar = document.getElementById('convBatchBar');
  const batchBtn = document.getElementById('convBatchExportBtn');
  const clearBtn = document.getElementById('convClearBtn');
  if (bar) {
    bar.classList.toggle('hidden', state.convBatchItems.length === 0);
    if (state.convBatchItems.length > 0) bar.innerHTML = renderBatchChipsHtml('converter', state.convBatchItems, state.convActiveIdx);
  }
  if (batchBtn) {
    batchBtn.classList.toggle('hidden', state.convBatchItems.length <= 1);
    batchBtn.innerHTML = `${icon('package')} 打包导出 ZIP (${state.convBatchItems.length} 张)`;
  }
  if (clearBtn) clearBtn.classList.toggle('hidden', state.convBatchItems.length === 0);
}

function drawRoundedToCanvas(canvas, img, r) {
  const ctx = canvas.getContext('2d');
  canvas.width = img.width;
  canvas.height = img.height;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const rad = Math.min(r, canvas.width / 2, canvas.height / 2);
  ctx.beginPath();
  ctx.moveTo(rad, 0);
  ctx.arcTo(canvas.width, 0, canvas.width, canvas.height, rad);
  ctx.arcTo(canvas.width, canvas.height, 0, canvas.height, rad);
  ctx.arcTo(0, canvas.height, 0, 0, rad);
  ctx.arcTo(0, 0, canvas.width, 0, rad);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, 0, 0);
}

export function previewRadiusImage() {
  const slider = document.getElementById('radiusSlider');
  const canvas = document.getElementById('radiusCanvas');
  if (!canvas || !slider) return;
  toolSessionCache.radiusVal = slider.value;
  const r = parseInt(slider.value, 10);
  const label = document.getElementById('radiusValLabel');
  if (label) label.textContent = r + 'px';

  const cur = state.radiusBatchItems[state.radiusActiveIdx];
  if (!cur) {
    const ctx = canvas.getContext('2d');
    canvas.width = 0;
    canvas.height = 0;
    ctx?.clearRect(0, 0, 0, 0);
    return;
  }
  drawRoundedToCanvas(canvas, cur.img, r);
}

export async function batchExportRadiusImages() {
  if (state.radiusBatchItems.length === 0) { showToast('💡 请先选择或粘贴图片'); return; }
  const btn = document.getElementById('radiusBatchExportBtn');
  if (btn) btn.disabled = true;
  try {
    const r = parseInt(toolSessionCache.radiusVal || '36', 10);
    const offscreen = document.createElement('canvas');
    const entries = [];
    const usedNames = new Set();
    for (let i = 0; i < state.radiusBatchItems.length; i++) {
      const item = state.radiusBatchItems[i];
      if (btn) btn.innerHTML = `${icon('hourglass')} 打包中 (${i + 1}/${state.radiusBatchItems.length})…`;
      drawRoundedToCanvas(offscreen, item.img, r);
      const blob = await canvasToBlob(offscreen, 'image/png');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      entries.push({ name: makeUniqueZipName(item.name, '_rounded', 'png', usedNames), data: bytes });
    }
    const zipBlob = createUncompressedZipBlob(entries);
    triggerBlobDownload(zipBlob, `rounded_images_${new Date().toISOString().slice(0, 10)}.zip`);
    showToast(`📦 已离线打包导出 ${entries.length} 张圆角 PNG (.zip)`);
  } catch {
    showToast('❌ 批量打包失败，请检查图片尺寸');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `${icon('package')} 打包导出 ZIP (${state.radiusBatchItems.length} 张)`;
    }
  }
}

export function drawConvertedImageToCanvas(canvas, img, w, h, fmt) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (fmt === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.clearRect(0, 0, w, h);
  }
  ctx.drawImage(img, 0, 0, w, h);
}

export function updateConvertedPreview(deferEstimate = false) {
  const q = document.getElementById('convQuality')?.value || '88';
  const fmt = document.getElementById('convFormat')?.value || 'image/jpeg';
  const scaleStr = document.getElementById('convScale')?.value || '1';
  toolSessionCache.convQuality = q;
  toolSessionCache.convFormat = fmt;
  toolSessionCache.convScale = scaleStr;
  const ql = document.getElementById('convQualityLabel');
  if (ql) ql.textContent = q + '%';

  const cur = state.convBatchItems[state.convActiveIdx];
  const canvas = document.getElementById('convCanvas');
  const badge = document.getElementById('convInfoBadge');
  clearTimeout(state.convEstimateTimer);
  if (!cur || !canvas) {
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (badge) badge.textContent = '支持一次拖入多张图片批量转 WebP / 压缩，或按 Ctrl+V 粘贴截图';
    return;
  }

  const scale = parseFloat(scaleStr);
  const w = Math.max(1, Math.round(cur.img.width * scale));
  const h = Math.max(1, Math.round(cur.img.height * scale));
  if (!deferEstimate || canvas.width !== w || canvas.height !== h) {
    drawConvertedImageToCanvas(canvas, cur.img, w, h, fmt);
  }
  if (badge) badge.textContent = `当前: ${cur.name} ｜ ${w} × ${h} px ｜ 体积计算中...`;

  const seq = ++state.convEstimateSeq;
  const runEstimate = async () => {
    try {
      const blob = await canvasToBlob(canvas, fmt, parseInt(q, 10) / 100);
      if (seq !== state.convEstimateSeq) return;
      const kb = Math.max(1, Math.round(blob.size / 1024));
      const liveBadge = document.getElementById('convInfoBadge');
      if (liveBadge) liveBadge.textContent = `当前: ${cur.name} ｜ ${w} × ${h} px ｜ 预计体积: ~${kb} KB`;
    } catch {}
  };
  if (deferEstimate) state.convEstimateTimer = setTimeout(runEstimate, 120);
  else runEstimate();
}

export async function batchExportConvertedImages() {
  if (state.convBatchItems.length === 0) { showToast('💡 请先选择或粘贴图片'); return; }
  const btn = document.getElementById('convBatchExportBtn');
  if (btn) btn.disabled = true;
  try {
    const fmt = toolSessionCache.convFormat;
    const scale = parseFloat(toolSessionCache.convScale || '1');
    const quality = parseInt(toolSessionCache.convQuality || '88', 10) / 100;
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[fmt] || 'jpg';
    const offscreen = document.createElement('canvas');
    const entries = [];
    const usedNames = new Set();

    for (let i = 0; i < state.convBatchItems.length; i++) {
      const item = state.convBatchItems[i];
      if (btn) btn.innerHTML = `${icon('hourglass')} 打包中 (${i + 1}/${state.convBatchItems.length})…`;
      const w = Math.max(1, Math.round(item.img.width * scale));
      const h = Math.max(1, Math.round(item.img.height * scale));
      drawConvertedImageToCanvas(offscreen, item.img, w, h, fmt);
      const blob = await canvasToBlob(offscreen, fmt, quality);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      entries.push({ name: makeUniqueZipName(item.name, '', ext, usedNames), data: bytes });
    }
    const zipBlob = createUncompressedZipBlob(entries);
    triggerBlobDownload(zipBlob, `converted_${ext}_${new Date().toISOString().slice(0, 10)}.zip`);
    showToast(`📦 已离线打包导出 ${entries.length} 张 ${ext.toUpperCase()} 图片 (.zip)`);
  } catch {
    showToast('❌ 批量打包失败，请检查图片参数');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `${icon('package')} 打包导出 ZIP (${state.convBatchItems.length} 张)`;
    }
  }
}

export function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        const baseName = (file.name || `img_${Date.now().toString().slice(-4)}`).replace(/\.[^.]+$/, '') || 'image';
        resolve({ name: baseName, img });
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function loadImageFilesToActiveTool(fileList, targetTool = state.currentToolType) {
  const imgFiles = Array.from(fileList || []).filter(f => f && f.type && f.type.startsWith('image/'));
  if (imgFiles.length === 0) return;

  if (targetTool === 'palette') {
    try {
      const loaded = await readImageFile(imgFiles[0]);
      state.paletteSourceImg = loaded.img;
      // 调色板工具自行渲染（通过动态导入避免循环依赖）
      const { drawPaletteImg } = await import('./color-picker.js');
      drawPaletteImg(loaded.img);
      showToast('🎨 已完成主色聚类调色板提取');
    } catch { showToast('❌ 读取图片失败'); }
    return;
  }

  const loadedItems = [];
  for (const f of imgFiles.slice(0, 20)) {
    try { loadedItems.push(await readImageFile(f)); } catch {}
  }
  if (loadedItems.length === 0) return;

  if (targetTool === 'radius') {
    state.radiusBatchItems = [...state.radiusBatchItems, ...loadedItems].slice(-20);
    state.radiusActiveIdx = state.radiusBatchItems.length - 1;
    renderRadiusBatchBar();
    previewRadiusImage();
    showToast(loadedItems.length > 1 ? `🖼️ 已批量载入 ${loadedItems.length} 张图片（队列共 ${state.radiusBatchItems.length} 张）` : '🖼️ 图片已载入圆角合成器');
  } else if (targetTool === 'converter') {
    state.convBatchItems = [...state.convBatchItems, ...loadedItems].slice(-20);
    state.convActiveIdx = state.convBatchItems.length - 1;
    renderConvBatchBar();
    updateConvertedPreview();
    showToast(loadedItems.length > 1 ? `🔄 已批量载入 ${loadedItems.length} 张图片（队列共 ${state.convBatchItems.length} 张）` : '🔄 图片已载入格式转换器');
  }
}
