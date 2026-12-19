/* ==========================================================================
   本地工具箱路由调度器
   9 个工具拆分为 js/app/tools/*.js 子模块，点击工具时按需动态 import() 懒加载
   ========================================================================== */

import { state, toolSessionCache } from './state.js';
import { showToast } from './ui-utils.js';
import { loadImageFilesToActiveTool } from './tools/shared.js';
import { disconnectLiquidControls, enhanceLiquidControls } from './liquid-glass.js';
import { BUILTIN_TOOLS } from '../shared/constants.js';
import { icon, splitEmojiPrefix } from '../shared/svg-icons.js';

export const TOOL_LOADERS = {
  json: () => import('./tools/json-formatter.js'),
  text: () => import('./tools/text-stats.js'),
  radius: () => import('./tools/image-round.js'),
  time: () => import('./tools/time-ue5-color.js'),
  palette: () => import('./tools/color-picker.js'),
  converter: () => import('./tools/image-convert.js'),
  cgcalc: () => import('./tools/cg-timecode.js'),
  codec: () => import('./tools/codec-password.js'),
  prompt: () => import('./tools/prompt-library.js')
};

const IMAGE_TOOLS = new Set(['radius', 'palette', 'converter']);
const loadedTools = new Map();

function createToolContext() {
  return { showToast, state, toolSessionCache };
}

export async function openToolModal(type) {
  const modal = document.getElementById('toolModal');
  const title = document.getElementById('toolModalTitle');
  const body = document.getElementById('toolModalBody');
  const loader = TOOL_LOADERS[type];
  if (!modal || !body || !loader) return;

  state.currentToolType = type;
  try {
    let mod = loadedTools.get(type);
    if (!mod) {
      mod = await loader();
      loadedTools.set(type, mod);
    }
    // 异步加载期间用户可能已切换/关闭工具
    if (state.currentToolType !== type) return;
    if (title) {
      const meta = BUILTIN_TOOLS.find(t => t.type === type);
      const parsed = splitEmojiPrefix(mod.title || meta?.title || '本地工具');
      title.innerHTML = `<span class="ico">${icon(meta?.icon || 'wrench')}</span><span>${parsed.text}</span>`;
    }
    // 切换工具子模块前释放旧滑块/控件观察者，避免观察已脱离 DOM 的节点
    disconnectLiquidControls(body);
    mod.mount(body, createToolContext());
    enhanceLiquidControls(body);
    modal.classList.remove('hidden');
  } catch (err) {
    console.error('工具模块加载失败:', err);
    showToast('工具加载失败，请刷新页面重试');
  }
}

export function closeToolModal() {
  state.currentToolType = '';
  const body = document.getElementById('toolModalBody');
  if (body) disconnectLiquidControls(body);
  document.getElementById('toolModal')?.classList.add('hidden');
}

export function bindToolsEvents() {
  document.getElementById('toolModal')?.addEventListener('click', e => {
    if (e.target.id === 'toolModal') closeToolModal();
  });
  document.getElementById('closeToolModalBtn')?.addEventListener('click', closeToolModal);

  const toolBody = document.getElementById('toolModalBody');
  toolBody?.addEventListener('dragover', e => {
    const dz = e.target.closest('[data-img-dropzone]');
    if (dz) { e.preventDefault(); dz.classList.add('nav-drop-target'); }
  });
  toolBody?.addEventListener('dragleave', e => {
    const dz = e.target.closest('[data-img-dropzone]');
    if (dz && !dz.contains(e.relatedTarget)) dz.classList.remove('nav-drop-target');
  });
  toolBody?.addEventListener('drop', e => {
    const dz = e.target.closest('[data-img-dropzone]');
    if (!dz) return;
    e.preventDefault();
    dz.classList.remove('nav-drop-target');
    if (e.dataTransfer?.files?.length) {
      loadImageFilesToActiveTool(e.dataTransfer.files, dz.getAttribute('data-img-dropzone'));
    }
  });

  document.addEventListener('paste', e => {
    if (!IMAGE_TOOLS.has(state.currentToolType)) return;
    const modal = document.getElementById('toolModal');
    if (!modal || modal.classList.contains('hidden')) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      loadImageFilesToActiveTool(files, state.currentToolType);
    }
  });
}
