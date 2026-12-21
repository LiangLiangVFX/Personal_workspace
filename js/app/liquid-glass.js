/* ==========================================================================
   Liquid Glass 统一门面（对外导出签名保持兼容）
   子模块：
     - ./glass/refraction.js     SVG 位移图折射引擎 / LRU 缓存 / 降级判定
     - ./glass/spring-buttons.js 弹簧物理 / 指针高光 / 主按钮
     - ./glass/glass-widgets.js  开关滑块 / 分段标签 / Dock 指示器 / 观察者生命周期
     - ./glass/lens-webgl.js    滑动确认条与 WebGL2 透镜（首次使用时动态 import 懒加载）
   无障碍 inert 逻辑已回归基础层 js/app/ui-utils.js（bootstrap 独立初始化）。
   ========================================================================== */

import { icon } from '../shared/svg-icons.js';
import { logEvent } from '../shared/diagnostics.js';
import { supportsSvgBackdropRefraction } from './glass/refraction.js';
import { initGlassControls } from './glass/glass-widgets.js';

export {
  clamp,
  prefersReducedMotion,
  prefersReducedTransparency,
  refractionCacheKey,
  buildDisplacementMapPixels,
  supportsSvgBackdropRefraction,
  canUseSvgRefraction,
  getRefractionFilter,
  applyRefraction,
  resetRefractionCache
} from './glass/refraction.js';

export {
  Spring,
  bindLiquidButtons
} from './glass/spring-buttons.js';

export {
  enhanceLiquidControls,
  disconnectLiquidControls,
  enhanceGlassTabs,
  enhanceDockTabs
} from './glass/glass-widgets.js';

/* ---------- 滑动确认条：动态加载 lens-webgl.js，失败时无缝降级 CSS 玻璃球 ---------- */
let lensModule = null;
let fallbackHandle = null;
let mountToken = 0;

function escapeAttr(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function mountFallbackSlide(container, { label = '滑动确认', onConfirm } = {}) {
  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="lg-slide" data-lg-slide>
      <div class="lg-slide-track">
        <div class="lg-slide-fill"></div>
        <span class="lg-slide-label">${escapeAttr(label)}</span>
      </div>
      <button type="button" class="lg-slide-knob" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="${escapeAttr(label)}">
        <span class="lg-slide-knob-icon">${icon('arrow-right', { weight: 2 })}</span>
      </button>
    </div>`;
  const root = container.querySelector('[data-lg-slide]');
  const knob = container.querySelector('.lg-slide-knob');
  const fill = container.querySelector('.lg-slide-fill');
  const labelEl = container.querySelector('.lg-slide-label');
  if (!root || !knob) return null;
  let done = false;
  const complete = () => {
    if (done) return;
    done = true;
    root.classList.add('is-complete');
    knob.classList.add('is-complete');
    if (labelEl) labelEl.textContent = '已确认';
    if (fill) fill.style.width = '100%';
    knob.setAttribute('aria-valuenow', '100');
    if (typeof onConfirm === 'function') onConfirm();
  };
  knob.addEventListener('pointerdown', complete);
  knob.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ' || e.key === 'End') {
      e.preventDefault();
      complete();
    }
  });
  return { destroy: () => { container.innerHTML = ''; } };
}

export function destroySlideToConfirm() {
  mountToken++;
  if (lensModule?.destroySlideToConfirm) lensModule.destroySlideToConfirm();
  if (fallbackHandle?.destroy) fallbackHandle.destroy();
  fallbackHandle = null;
}

export function mountSlideToConfirm(container, opts = {}) {
  if (!container || typeof window === 'undefined') return null;
  destroySlideToConfirm();
  const token = ++mountToken;
  const start = mod => {
    if (token !== mountToken) return;
    lensModule = mod;
    fallbackHandle = null;
    mod.mountSlideToConfirm(container, opts);
  };
  if (lensModule) {
    start(lensModule);
  } else {
    import('./glass/lens-webgl.js')
      .then(start)
      .catch(err => {
        if (token !== mountToken) return;
        logEvent('degrade', 'WebGL2 透镜模块加载失败，滑动确认降级为 CSS 玻璃球', { level: 'warn', meta: { error: String(err?.message || err) } });
        fallbackHandle = mountFallbackSlide(container, opts);
      });
  }
  return { destroy: destroySlideToConfirm };
}

/* ---------- 初始化入口 ---------- */
let glassInitialized = false;

export function initLiquidGlass() {
  if (glassInitialized || typeof document === 'undefined') return;
  glassInitialized = true;
  if (!supportsSvgBackdropRefraction()) {
    logEvent('degrade', '当前环境不支持 SVG backdrop 折射，已降级常规毛玻璃', { level: 'info' });
  }
  initGlassControls(document);
}
