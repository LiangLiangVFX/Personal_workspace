/* ==========================================================================
   Liquid Glass 液态玻璃交互引擎（零依赖 Vanilla JS 移植）
   参考 Liquid Glass UI 的交互模型：
     - 弹簧物理：主按钮悬停"呼吸"、按压膨胀、释放果冻回弹、可拖拽橡皮筋回弹
     - 指针跟随高光：玻璃表面 / 按钮的镜面高光随光标移动
     - 玻璃开关 / 玻璃滑块（增强原生 checkbox / range，保持表单语义与键盘可达）
     - 玻璃分段标签：搜索框引擎切换的弹簧滑块指示器
     - 滑动确认条：破坏性操作防误触，旋钮内置 WebGL2 折射透镜（不可用自动降级 CSS）
   全部效果遵循 prefers-reduced-motion，且无 WebGL 时不影响任何功能。
   ========================================================================== */

import { icon } from '../shared/svg-icons.js';
import { logEvent } from '../shared/diagnostics.js';

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

/** 轻量阻尼弹簧（数值积分），用于按钮按压与橡皮筋回弹 */
export class Spring {
  constructor(value = 0, { stiffness = 380, damping = 26, mass = 1 } = {}) {
    this.value = value;
    this.velocity = 0;
    this.target = value;
    this.stiffness = stiffness;
    this.damping = damping;
    this.mass = mass;
  }

  step(dt) {
    const clampedDt = Math.min(0.032, Math.max(0, dt));
    const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
    this.velocity += (force / this.mass) * clampedDt;
    this.value += this.velocity * clampedDt;
    return this.value;
  }

  get settled() {
    return Math.abs(this.value - this.target) < 0.0005 && Math.abs(this.velocity) < 0.001;
  }
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function prefersReducedTransparency() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

function escapeAttr(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* --------------------------------------------------------------------------
   1. 主按钮弹簧按压 / 可拖拽回弹（事件委托，动态渲染的按钮自动生效）
   -------------------------------------------------------------------------- */
const buttonStates = new WeakMap();
let buttonsBound = false;

function getButtonState(el) {
  let st = buttonStates.get(el);
  if (!st) {
    st = {
      sx: new Spring(1, { stiffness: 430, damping: 22 }),
      sy: new Spring(1, { stiffness: 360, damping: 24 }),
      px: new Spring(0, { stiffness: 260, damping: 18 }),
      py: new Spring(0, { stiffness: 260, damping: 18 }),
      raf: 0,
      pressing: false,
      dragging: false,
      hover: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      moved: 0,
      suppressClick: false
    };
    buttonStates.set(el, st);
  }
  return st;
}

function runButtonLoop(el, st) {
  if (st.raf) return;
  if (prefersReducedMotion()) {
    el.style.transform = '';
    return;
  }
  let last = performance.now();
  const tick = now => {
    const dt = (now - last) / 1000;
    last = now;
    st.sx.step(dt);
    st.sy.step(dt);
    st.px.step(dt);
    st.py.step(dt);

    let scaleX = st.sx.value;
    let scaleY = st.sy.value;
    if (st.dragging) {
      const dist = Math.hypot(st.px.value, st.py.value);
      const stretch = Math.min(0.12, dist / 150);
      scaleX *= 1 + stretch;
      scaleY *= 1 + stretch * 0.55;
    }
    el.style.transform = `translate3d(${st.px.value.toFixed(2)}px, ${st.py.value.toFixed(2)}px, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`;

    const settled = st.sx.settled && st.sy.settled && st.px.settled && st.py.settled;
    if (settled) {
      st.raf = 0;
      if (!st.pressing) el.style.transform = '';
      el.classList.remove('lg-pulling');
      return;
    }
    st.raf = requestAnimationFrame(tick);
  };
  st.raf = requestAnimationFrame(tick);
}

function findLiquidButton(target) {
  if (!target || typeof target.closest !== 'function') return null;
  const btn = target.closest('button.theme-solid-bg, button[data-lg-btn]');
  if (!btn || btn.disabled) return null;
  return btn;
}

function updateSpecularHighlight(target, clientX, clientY) {
  if (!target || typeof target.closest !== 'function') return;
  const surface = target.closest(
    '.modal-backdrop .specular-card, #commandPalette .specular-card, #accentColorPopover, #recentVisitsPopover, #cardContextMenu, #toastContainer .toast-animate, button.theme-solid-bg, button[data-lg-btn], .lg-tabs'
  );
  if (!surface) return;
  const rect = surface.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  surface.style.setProperty('--lg-x', `${(((clientX - rect.left) / rect.width) * 100).toFixed(1)}%`);
  surface.style.setProperty('--lg-y', `${(((clientY - rect.top) / rect.height) * 100).toFixed(1)}%`);
}

function bindLiquidButtons() {
  if (buttonsBound || typeof document === 'undefined') return;
  buttonsBound = true;

  document.addEventListener('pointermove', e => {
    updateSpecularHighlight(e.target, e.clientX, e.clientY);

    // 拖拽中的按钮：橡皮筋跟手 + 沿拉扯方向拉伸
    const btn = findLiquidButton(e.target);
    const active = btn ? buttonStates.get(btn) : null;
    if (!active || !active.pressing || !active.dragging) return;
    if (active.pointerId !== null && e.pointerId !== active.pointerId) return;
    const dx = e.clientX - active.startX;
    const dy = e.clientY - active.startY;
    const rect = btn.getBoundingClientRect();
    const maxPull = clamp(rect.width * 0.05, 6, 12);
    active.px.target = clamp(dx, -maxPull, maxPull);
    active.py.target = clamp(dy, -maxPull, maxPull);
    runButtonLoop(btn, active);
  });

  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const btn = findLiquidButton(e.target);
    if (!btn) return;
    const st = getButtonState(btn);
    if (st.hover) return;
    st.hover = true;
    if (prefersReducedMotion()) return;
    // 双相位弹簧"呼吸"：横向膨胀略大于纵向
    st.sx.target = 1.045;
    st.sy.target = 1.03;
    runButtonLoop(btn, st);
  });

  document.addEventListener('pointerout', e => {
    const btn = findLiquidButton(e.target);
    if (!btn) return;
    if (e.relatedTarget && btn.contains(e.relatedTarget)) return;
    const st = getButtonState(btn);
    st.hover = false;
    if (st.pressing) return;
    st.sx.target = 1;
    st.sy.target = 1;
    runButtonLoop(btn, st);
  });

  document.addEventListener('pointerdown', e => {
    const btn = findLiquidButton(e.target);
    if (!btn) return;
    const st = getButtonState(btn);
    st.pressing = true;
    st.dragging = false;
    st.pointerId = e.pointerId;
    st.startX = e.clientX;
    st.startY = e.clientY;
    st.moved = 0;
    st.suppressClick = false;
    if (prefersReducedMotion()) return;
    st.sx.target = 1.07;
    st.sy.target = 1.07;
    runButtonLoop(btn, st);
  });

  document.addEventListener('pointermove', e => {
    const btn = findLiquidButton(e.target);
    const st = btn ? buttonStates.get(btn) : null;
    if (!st || !st.pressing) return;
    if (st.pointerId !== null && e.pointerId !== st.pointerId) return;
    const dist = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
    st.moved = Math.max(st.moved, dist);
    if (!st.dragging && dist > 5 && btn.hasAttribute('data-lg-pull') && e.pointerType !== 'touch') {
      st.dragging = true;
      btn.classList.add('lg-pulling');
    }
  });

  const releaseButton = e => {
    document.querySelectorAll('.lg-pulling').forEach(el => {
      const st = buttonStates.get(el);
      if (st && st.pressing && (st.pointerId === null || st.pointerId === e.pointerId)) {
        st.pressing = false;
        st.dragging = false;
        if (st.moved > 6) st.suppressClick = true;
        st.px.target = 0;
        st.py.target = 0;
        st.sx.target = st.hover ? 1.045 : 1;
        st.sy.target = st.hover ? 1.03 : 1;
        if (prefersReducedMotion()) {
          el.style.transform = '';
          el.classList.remove('lg-pulling');
        } else {
          runButtonLoop(el, st);
        }
      }
    });
    // 处理未进入 pulling 状态但按下的按钮
    document.querySelectorAll('button.theme-solid-bg, button[data-lg-btn]').forEach(btn => {
      const st = buttonStates.get(btn);
      if (!st || !st.pressing || (st.pointerId !== null && st.pointerId !== e.pointerId)) return;
      st.pressing = false;
      st.dragging = false;
      if (st.moved > 6) st.suppressClick = true;
      st.px.target = 0;
      st.py.target = 0;
      st.sx.target = st.hover ? 1.045 : 1;
      st.sy.target = st.hover ? 1.03 : 1;
      if (prefersReducedMotion()) {
        btn.style.transform = '';
        btn.classList.remove('lg-pulling');
      } else {
        runButtonLoop(btn, st);
      }
    });
  };

  document.addEventListener('pointerup', releaseButton);
  document.addEventListener('pointercancel', releaseButton);

  // 拖拽超过阈值后吞掉本次 click，避免误触发表单提交 / 跳转
  document.addEventListener('click', e => {
    const btn = findLiquidButton(e.target);
    if (!btn) return;
    const st = buttonStates.get(btn);
    if (st && st.suppressClick) {
      st.suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}

/* --------------------------------------------------------------------------
   1.5 SVG 位移图实时折射引擎（Chromium 原生 backdrop-filter: url(#filter)）
   - 位移图按「宽 x 高 x 圆角」缓存复用；纯函数 buildDisplacementMapPixels 可单测
   - 非 Chromium / 减少动态效果 / 降低透明度 时自动回退常规毛玻璃
   -------------------------------------------------------------------------- */
const SVG_NS = 'http://www.w3.org/2000/svg';
const REFRACTION_CACHE_LIMIT = 32;
const refractionCache = new Map();
let refractionDefs = null;
let refractionSupported = null;

export function refractionCacheKey(width, height, radius) {
  const w = Math.max(8, Math.round(width || 8));
  const h = Math.max(8, Math.round(height || 8));
  const r = Math.max(0, Math.round(radius || 0));
  return `${w}x${h}r${r}`;
}

/**
 * 生成圆角矩形边缘折射位移图（RGBA 像素）：
 * R 通道 = X 位移，G 通道 = Y 位移（128 为中性），边缘带向内侧采样形成透镜弯折。
 */
export function buildDisplacementMapPixels(width, height, radius) {
  const w = Math.max(8, Math.round(width || 8));
  const h = Math.max(8, Math.round(height || 8));
  const r = clamp(radius || 0, 0, Math.min(w, h) / 2);
  const data = new Uint8ClampedArray(w * h * 4);
  const hw = w / 2;
  const hh = h / 2;
  const edge = Math.max(4, Math.min(w, h) * 0.24);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw;
      const py = y + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r);
      const qy = Math.abs(py) - (hh - r);
      const ax = Math.max(qx, 0);
      const ay = Math.max(qy, 0);
      const dist = Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
      let nx = 0;
      let ny = 0;
      if (ax > 0 || ay > 0) {
        const len = Math.hypot(ax, ay) || 1;
        nx = Math.sign(px) * (ax / len);
        ny = Math.sign(py) * (ay / len);
      } else if (Math.abs(qx) > Math.abs(qy)) {
        nx = Math.sign(px);
      } else {
        ny = Math.sign(py);
      }
      const t = clamp((dist + edge) / edge, 0, 1);
      const strength = t * t * (3 - 2 * t);
      const i = (y * w + x) * 4;
      data[i] = 128 - nx * strength * 110;
      data[i + 1] = 128 - ny * strength * 110;
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

export function supportsSvgBackdropRefraction() {
  if (refractionSupported !== null) return refractionSupported;
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof navigator === 'undefined') {
    refractionSupported = false;
    return false;
  }
  const ua = navigator.userAgent || '';
  const isChromium = /Chrome|Chromium|Edg\//.test(ua) && !/Firefox\//.test(ua);
  if (!isChromium) {
    refractionSupported = false;
    return false;
  }
  try {
    const probe = document.createElement('div');
    probe.style.backdropFilter = 'url(#lg-refract-probe)';
    const val = probe.style.backdropFilter || probe.style.webkitBackdropFilter || '';
    refractionSupported = String(val).includes('url(');
  } catch {
    refractionSupported = false;
  }
  return refractionSupported;
}

export function canUseSvgRefraction() {
  return !prefersReducedMotion() && !prefersReducedTransparency() && supportsSvgBackdropRefraction();
}

function ensureRefractionDefs() {
  if (refractionDefs && refractionDefs.isConnected) return refractionDefs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('id', 'lg-refract-defs');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
  const defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  refractionDefs = defs;
  return defs;
}

function createFilterElement(key, width, height, radius, scale) {
  const { data, width: w, height: h } = buildDisplacementMapPixels(width, height, radius);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ImageData === 'undefined') return null;
  ctx.putImageData(new ImageData(data, w, h), 0, 0);
  const dataUrl = canvas.toDataURL('image/png');

  const filterId = `lg-refract-${key}`;
  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', filterId);
  filter.setAttribute('x', '0');
  filter.setAttribute('y', '0');
  filter.setAttribute('width', '100%');
  filter.setAttribute('height', '100%');
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  const feImage = document.createElementNS(SVG_NS, 'feImage');
  feImage.setAttribute('href', dataUrl);
  feImage.setAttribute('x', '0');
  feImage.setAttribute('y', '0');
  feImage.setAttribute('width', String(w));
  feImage.setAttribute('height', String(h));
  feImage.setAttribute('preserveAspectRatio', 'none');
  feImage.setAttribute('result', 'map');
  const feDisp = document.createElementNS(SVG_NS, 'feDisplacementMap');
  feDisp.setAttribute('in', 'SourceGraphic');
  feDisp.setAttribute('in2', 'map');
  feDisp.setAttribute('scale', String(scale));
  feDisp.setAttribute('xChannelSelector', 'R');
  feDisp.setAttribute('yChannelSelector', 'G');
  filter.appendChild(feImage);
  filter.appendChild(feDisp);
  return { filter, filterId };
}

/** 获取（或生成并缓存）指定尺寸的 SVG 折射滤镜 */
export function getRefractionFilter(width, height, radius, scale = 14) {
  if (!canUseSvgRefraction()) return null;
  const key = refractionCacheKey(width, height, radius);
  const cached = refractionCache.get(key);
  if (cached) {
    // LRU：命中后移到末尾
    refractionCache.delete(key);
    refractionCache.set(key, cached);
    return cached;
  }
  const defs = ensureRefractionDefs();
  const built = createFilterElement(key, width, height, radius, scale);
  if (!built) return null;
  defs.appendChild(built.filter);
  const entry = { key, filterId: built.filterId, filterValue: `url(#${built.filterId})`, scale };
  refractionCache.set(key, entry);
  while (refractionCache.size > REFRACTION_CACHE_LIMIT) {
    const oldestKey = refractionCache.keys().next().value;
    const old = refractionCache.get(oldestKey);
    if (old) document.getElementById(old.filterId)?.remove();
    refractionCache.delete(oldestKey);
  }
  return entry;
}

/** 给元素应用 SVG 折射 backdrop-filter；降级环境返回 false 并保留原毛玻璃样式 */
export function applyRefraction(el, { width, height, radius, scale = 14 } = {}) {
  if (!el || !canUseSvgRefraction()) {
    if (el) el.classList.add('lg-refract-fallback');
    return false;
  }
  const w = Math.round(width || el.offsetWidth || 0);
  const h = Math.round(height || el.offsetHeight || 0);
  if (w < 8 || h < 8) return false;
  const r = radius == null ? Math.min(w, h) / 2 : radius;
  const entry = getRefractionFilter(w, h, r, scale);
  if (!entry) return false;
  const value = `${entry.filterValue} saturate(1.18)`;
  el.classList.add('lg-refracting');
  el.style.setProperty('--lg-refract-filter', entry.filterValue);
  el.style.backdropFilter = value;
  el.style.webkitBackdropFilter = value;
  el.dataset.lgRefractKey = entry.key;
  return true;
}

/** 清理折射缓存（主要供测试与调试使用） */
export function resetRefractionCache() {
  refractionCache.clear();
  if (refractionDefs) {
    refractionDefs.innerHTML = '';
  }
  refractionSupported = null;
}

/* --------------------------------------------------------------------------
   2. 玻璃开关 / 玻璃滑块（渐进增强原生表单控件）
   -------------------------------------------------------------------------- */
export function enhanceLiquidControls(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;

  root.querySelectorAll('input[type="checkbox"][data-lg-switch]').forEach(input => {
    if (input.parentElement && input.parentElement.classList.contains('lg-switch')) return;
    const wrap = document.createElement('span');
    wrap.className = 'lg-switch';
    input.parentNode.insertBefore(wrap, input);
    input.classList.add('lg-switch-input');
    input.setAttribute('role', 'switch');
    wrap.appendChild(input);

    const track = document.createElement('span');
    track.className = 'lg-switch-track';
    track.setAttribute('aria-hidden', 'true');
    const knob = document.createElement('span');
    knob.className = 'lg-switch-knob';
    track.appendChild(knob);
    wrap.appendChild(track);

    const sync = () => {
      wrap.classList.toggle('is-on', !!input.checked);
      input.setAttribute('aria-checked', String(!!input.checked));
    };
    input.addEventListener('change', sync);
    const setPressing = on => wrap.classList.toggle('is-pressing', on);
    input.addEventListener('pointerdown', () => setPressing(true));
    input.addEventListener('pointerup', () => setPressing(false));
    input.addEventListener('pointercancel', () => setPressing(false));
    input.addEventListener('pointerleave', () => setPressing(false));
    input.addEventListener('keydown', e => {
      if (e.key === ' ' || e.key === 'Enter') setPressing(true);
    });
    input.addEventListener('keyup', () => setPressing(false));
    applyRefraction(track, { width: 44, height: 26, radius: 13, scale: 8 });
    applyRefraction(knob, { width: 20, height: 20, radius: 10, scale: 6 });
    sync();
  });

  root.querySelectorAll('input[type="range"][data-lg-slider]').forEach(input => {
    if (input.parentElement && input.parentElement.classList.contains('lg-slider')) return;
    const wrap = document.createElement('span');
    wrap.className = 'lg-slider';
    if (input.classList.contains('flex-1')) wrap.classList.add('flex-1');
    if (input.classList.contains('w-full')) wrap.classList.add('w-full');
    if (input.classList.contains('mt-2')) wrap.classList.add('mt-2');
    input.parentNode.insertBefore(wrap, input);
    input.classList.add('lg-slider-input');
    wrap.appendChild(input);

    const track = document.createElement('span');
    track.className = 'lg-slider-track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'lg-slider-fill';
    track.appendChild(fill);
    const thumb = document.createElement('span');
    thumb.className = 'lg-slider-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    wrap.appendChild(track);
    wrap.appendChild(thumb);

    const sync = () => {
      const min = parseFloat(input.min || '0');
      const max = parseFloat(input.max || '100');
      const val = parseFloat(input.value || '0');
      const pct = max > min ? clamp(((val - min) / (max - min)) * 100, 0, 100) : 0;
      wrap.style.setProperty('--lg-pct', `${pct.toFixed(2)}%`);
    };
    let adjustTimer = 0;
    const setDragging = on => wrap.classList.toggle('is-dragging', on);
    const markAdjusting = () => {
      wrap.classList.add('is-dragging');
      clearTimeout(adjustTimer);
      adjustTimer = setTimeout(() => wrap.classList.remove('is-dragging'), 220);
    };
    input.addEventListener('pointerdown', () => setDragging(true));
    input.addEventListener('pointerup', () => markAdjusting());
    input.addEventListener('pointercancel', () => setDragging(false));
    input.addEventListener('input', () => { sync(); markAdjusting(); });
    input.addEventListener('change', sync);
    input.addEventListener('keydown', markAdjusting);
    const syncRefraction = () => {
      const tw = track.offsetWidth;
      if (tw > 8) applyRefraction(track, { width: tw, height: 8, radius: 4, scale: 6 });
      applyRefraction(thumb, { width: 22, height: 22, radius: 11, scale: 8 });
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(syncRefraction);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncRefraction);
      ro.observe(wrap);
    }
    sync();
  });
}

/* --------------------------------------------------------------------------
   3. 玻璃分段标签（搜索引擎切换指示器，弹簧滑动）
   -------------------------------------------------------------------------- */
export function enhanceGlassTabs(container, { itemSelector = '.engine-tab', activeClass = 'engine-tab-active' } = {}) {
  if (!container || container.dataset.lgTabsReady === '1') return null;
  const tabs = Array.from(container.querySelectorAll(itemSelector));
  if (tabs.length === 0) return null;
  container.dataset.lgTabsReady = '1';
  container.classList.add('lg-tabs');

  const indicator = document.createElement('span');
  indicator.className = 'lg-tab-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  container.insertBefore(indicator, container.firstChild);

  const position = () => {
    const active = container.querySelector(`.${activeClass}`) || tabs[0];
    if (!active) return;
    const cRect = container.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    const x = aRect.left - cRect.left - container.clientLeft + container.scrollLeft;
    const y = aRect.top - cRect.top - container.clientTop + container.scrollTop;
    indicator.style.width = `${aRect.width}px`;
    indicator.style.height = `${aRect.height}px`;
    indicator.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    if (aRect.width > 0 && aRect.height > 0) {
      applyRefraction(indicator, { width: aRect.width, height: aRect.height, radius: aRect.height / 2, scale: 14 });
    }
  };

  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(position);
    tabs.forEach(tab => mo.observe(tab, { attributes: true, attributeFilter: ['class'] }));
  }
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(position);
    ro.observe(container);
    tabs.forEach(tab => ro.observe(tab));
  }
  if (typeof window !== 'undefined') window.addEventListener('resize', position);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(position);
  position();
  return { position };
}

/* --------------------------------------------------------------------------
   3.5 空间 Dock 玻璃滑块指示器（Travel：带边缘折射 + 弹簧过冲）
   -------------------------------------------------------------------------- */
export function enhanceDockTabs(container, { from = null } = {}) {
  if (!container || typeof document === 'undefined') return null;
  container.classList.add('lg-dock');
  let indicator = container.querySelector('.lg-dock-indicator');
  if (!indicator) {
    indicator = document.createElement('span');
    indicator.className = 'lg-dock-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    if (from) {
      indicator.style.width = `${from.width}px`;
      indicator.style.height = `${from.height}px`;
      indicator.style.transform = `translate3d(${from.x.toFixed(1)}px, ${from.y.toFixed(1)}px, 0)`;
    }
    container.insertBefore(indicator, container.firstChild);
    if (from) void indicator.offsetWidth;
  }
  const position = () => {
    const active = container.querySelector('.dock-item-active') || container.querySelector('[data-dock-space]');
    if (!active) return;
    const cRect = container.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    const w = aRect.width;
    const h = aRect.height;
    if (w <= 0 || h <= 0) return;
    const x = aRect.left - cRect.left - container.clientLeft + container.scrollLeft;
    const y = aRect.top - cRect.top - container.clientTop + container.scrollTop;
    indicator.style.width = `${w}px`;
    indicator.style.height = `${h}px`;
    indicator.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    applyRefraction(indicator, { width: w, height: h, radius: 12, scale: 12 });
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(position);
  position();
  if (typeof ResizeObserver !== 'undefined') {
    if (container._lgDockRo) container._lgDockRo.disconnect();
    const ro = new ResizeObserver(position);
    ro.observe(container);
    container._lgDockRo = ro;
  }
  if (!container._lgDockResizeBound && typeof window !== 'undefined') {
    container._lgDockResizeBound = true;
    window.addEventListener('resize', position);
  }
  return { position };
}

/* --------------------------------------------------------------------------
   4. WebGL2 折射透镜（滑动确认旋钮，渐进增强）
   -------------------------------------------------------------------------- */
function initLensRenderer(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return null;
  let gl = null;
  try {
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
  } catch {
    gl = null;
  }
  if (!gl) return null;

  const VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;
  const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uPointer;
uniform float uTime;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uProgress;

vec3 env(vec2 p) {
  float d1 = length(p - vec2(-0.35, 0.42));
  float d2 = length(p - vec2(0.42, -0.36));
  // 克制的中性清透玻璃底色 + 暗红警报光泽
  vec3 glass = uColorA;
  vec3 alert = uColorB;
  vec3 base = mix(glass, alert, smoothstep(-0.9, 0.9, p.x * 0.7 + p.y * 0.45) * 0.62);
  base += vec3(0.95, 0.97, 1.0) * smoothstep(0.85, 0.0, d1) * 0.30;
  base += vec3(0.95, 0.44, 0.48) * smoothstep(0.8, 0.0, d2) * 0.22;
  base += 0.025 * sin(p.y * 9.0 + uTime * 0.9);
  return base;
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  vec2 q = abs(p) - vec2(0.74, 0.74);
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.26;
  float aa = fwidth(sd) * 1.5 + 0.0001;
  float inside = smoothstep(aa, -aa, sd);
  if (inside <= 0.001) discard;

  float r2 = clamp(dot(p, p), 0.0, 1.0);
  vec2 n2 = p / max(length(p), 0.0001);
  float z = sqrt(max(0.0, 1.0 - r2 * 0.5));
  vec3 n = normalize(vec3(n2 * (0.5 + r2 * 0.45), z));

  vec3 refr = refract(vec3(0.0, 0.0, -1.0), n, 0.72);
  vec2 baseP = p * 0.55 + refr.xy * 0.85;
  float ca = 0.016 * (0.35 + r2);
  vec3 col;
  col.r = env(baseP + refr.xy * ca).r;
  col.g = env(baseP).g;
  col.b = env(baseP - refr.xy * ca).b;

  vec2 lp = uPointer * 0.8 + vec2(-0.35, 0.42);
  float spec = pow(max(0.0, dot(n, normalize(vec3(lp, 0.85)))), 16.0);
  float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 2.0);
  col += vec3(1.0) * spec * 0.7;
  col += mix(uColorB, vec3(1.0), 0.55) * rim * 0.38;
  col = mix(col, vec3(0.98, 0.92, 0.92), uProgress * 0.14);

  float alpha = inside * clamp(0.80 + rim * 0.28, 0.0, 1.0);
  outColor = vec4(col * alpha, alpha);
}`;

  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, VS);
  const fs = compile(gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) return null;

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const uPointer = gl.getUniformLocation(prog, 'uPointer');
  const uTime = gl.getUniformLocation(prog, 'uTime');
  const uColorA = gl.getUniformLocation(prog, 'uColorA');
  const uColorB = gl.getUniformLocation(prog, 'uColorB');
  const uProgress = gl.getUniformLocation(prog, 'uProgress');

  // 固定中性玻璃 + 暗红警报色，不再跟随主题强调色
  const colorA = [0.70, 0.74, 0.80];
  const colorB = [0.52, 0.10, 0.14];
  gl.uniform3fv(uColorA, colorA);
  gl.uniform3fv(uColorB, colorB);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let contextLost = false;
  const onLost = e => {
    e.preventDefault();
    contextLost = true;
  };
  canvas.addEventListener('webglcontextlost', onLost);

  return {
    draw(pointer = { x: 0, y: 0 }, time = 0, progress = 0) {
      if (contextLost || (typeof gl.isContextLost === 'function' && gl.isContextLost())) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.uniform2f(uPointer, pointer.x || 0, pointer.y || 0);
      gl.uniform1f(uTime, time || 0);
      gl.uniform1f(uProgress, progress || 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    destroy() {
      canvas.removeEventListener('webglcontextlost', onLost);
      try {
        gl.deleteBuffer(buf);
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      } catch {}
    }
  };
}

/* --------------------------------------------------------------------------
   5. 滑动确认条（破坏性操作防误触）
   -------------------------------------------------------------------------- */
let slideSession = null;

export function destroySlideToConfirm() {
  if (!slideSession) return;
  const s = slideSession;
  slideSession = null;
  if (s.cancelLens) s.cancelLens();
  if (s.raf) cancelAnimationFrame(s.raf);
  if (s.lens) s.lens.destroy();
  s.cleanup.forEach(fn => {
    try { fn(); } catch {}
  });
  if (s.wrap) s.wrap.innerHTML = '';
}

export function mountSlideToConfirm(container, { label = '滑动确认', onConfirm } = {}) {
  if (!container || typeof window === 'undefined') return null;
  destroySlideToConfirm();
  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="lg-slide" data-lg-slide>
      <div class="lg-slide-track">
        <div class="lg-slide-fill"></div>
        <span class="lg-slide-label">${escapeAttr(label)}</span>
      </div>
      <button type="button" class="lg-slide-knob" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="${escapeAttr(label)}">
        <canvas class="lg-slide-lens" width="84" height="84" aria-hidden="true"></canvas>
        <span class="lg-slide-knob-icon">${icon('arrow-right', { weight: 2 })}</span>
      </button>
    </div>`;

  const root = container.querySelector('[data-lg-slide]');
  const knob = container.querySelector('.lg-slide-knob');
  const knobIcon = container.querySelector('.lg-slide-knob-icon');
  const fill = container.querySelector('.lg-slide-fill');
  const labelEl = container.querySelector('.lg-slide-label');
  const canvas = container.querySelector('.lg-slide-lens');
  if (!root || !knob) return null;

  let x = 0;
  let completed = false;
  let dragging = false;
  let pointerId = null;
  let startOffset = 0;
  let springTimer = 0;
  const cleanup = [];

  const maxX = () => Math.max(1, root.clientWidth - knob.offsetWidth - 6);
  const progress = () => x / maxX();

  const setX = value => {
    x = clamp(value, 0, maxX());
    knob.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
    fill.style.width = `${(progress() * 100).toFixed(1)}%`;
    knob.setAttribute('aria-valuenow', String(Math.round(progress() * 100)));
    return progress();
  };

  const lens = initLensRenderer(canvas);
  if (!lens) logEvent('degrade', 'WebGL2 透镜不可用，滑动确认降级为 CSS 玻璃球', { level: 'warn' });
  let lensRaf = 0;
  let lensLast = 0;
  let lensTime = 0;
  const pointerTarget = { x: 0, y: 0 };
  const pointerSmooth = { x: 0, y: 0 };
  const setLensIdle = idle => { knob.dataset.lgLensIdle = idle ? '1' : '0'; };
  const drawLens = () => {
    if (!lens) return;
    lens.draw(prefersReducedMotion() ? pointerTarget : pointerSmooth, lensTime, completed ? 1 : progress());
  };
  const stopLensLoop = () => {
    if (lensRaf) cancelAnimationFrame(lensRaf);
    lensRaf = 0;
    setLensIdle(true);
  };
  const lensTick = now => {
    lensRaf = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - lensLast) / 1000));
    lensLast = now;
    const k = Math.min(1, dt * 9);
    pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * k;
    pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * k;
    const dx = Math.abs(pointerTarget.x - pointerSmooth.x);
    const dy = Math.abs(pointerTarget.y - pointerSmooth.y);
    if (dx < 0.002 && dy < 0.002) {
      pointerSmooth.x = pointerTarget.x;
      pointerSmooth.y = pointerTarget.y;
      drawLens();
      setLensIdle(true);
      return;
    }
    lensTime += dt * 0.35;
    drawLens();
    lensRaf = requestAnimationFrame(lensTick);
  };
  const kickLens = () => {
    if (!lens) return;
    if (prefersReducedMotion()) {
      drawLens();
      setLensIdle(true);
      return;
    }
    if (lensRaf) return;
    lensLast = performance.now();
    setLensIdle(false);
    lensRaf = requestAnimationFrame(lensTick);
  };

  const complete = () => {
    if (completed) return;
    completed = true;
    dragging = false;
    knob.classList.remove('is-springing');
    root.classList.add('is-complete');
    knob.classList.add('is-complete');
    labelEl.textContent = '已确认';
    knobIcon.innerHTML = '';
    setX(maxX());
    stopLensLoop();
    drawLens();
    if (typeof onConfirm === 'function') onConfirm();
  };

  const snapBack = () => {
    if (completed) return;
    knob.classList.add('is-springing');
    setX(0);
    clearTimeout(springTimer);
    springTimer = setTimeout(() => knob.classList.remove('is-springing'), 480);
    stopLensLoop();
    drawLens();
  };

  const onDown = e => {
    if (completed) return;
    e.preventDefault();
    dragging = true;
    pointerId = e.pointerId;
    startOffset = e.clientX - knob.getBoundingClientRect().left;
    knob.classList.remove('is-springing');
    try { knob.setPointerCapture?.(e.pointerId); } catch {}
    try { knob.focus({ preventScroll: true }); } catch {}
  };
  const onMove = e => {
    if (dragging && !completed) {
      if (pointerId !== null && e.pointerId !== pointerId) return;
      const trackRect = root.getBoundingClientRect();
      const p = setX(e.clientX - startOffset - trackRect.left - 3);
      if (p >= 0.92) complete();
      else drawLens();
    }
    // 透镜光源跟随指针（相对旋钮中心归一化）；仅指针移动时驱动，静止后自动停帧
    const rect = knob.getBoundingClientRect();
    if (rect.width > 0) {
      const nx = clamp(((e.clientX - (rect.left + rect.width / 2)) / rect.width) * 2, -1, 1);
      const ny = clamp(-((e.clientY - (rect.top + rect.height / 2)) / rect.height) * 2, -1, 1);
      if (Math.abs(nx - pointerTarget.x) > 0.01 || Math.abs(ny - pointerTarget.y) > 0.01) {
        pointerTarget.x = nx;
        pointerTarget.y = ny;
        kickLens();
      }
    }
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    if (pointerId !== null) {
      try { knob.releasePointerCapture?.(pointerId); } catch {}
    }
    pointerId = null;
    if (!completed) snapBack();
  };

  knob.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  cleanup.push(() => {
    knob.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    clearTimeout(springTimer);
  });

  knob.addEventListener('keydown', e => {
    if (completed) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      knob.classList.remove('is-springing');
      const p = setX((progress() + 0.12) * maxX());
      if (p >= 0.92) complete();
      else { stopLensLoop(); drawLens(); }
    } else if (e.key === 'End') {
      e.preventDefault();
      complete();
    } else if (e.key === 'Home' || e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      knob.classList.add('is-springing');
      setX(0);
      stopLensLoop();
      drawLens();
    }
  });

  if (lens) {
    knob.classList.add('has-lens');
    drawLens();
    setLensIdle(true);
  }

  slideSession = {
    wrap: container,
    lens,
    cleanup,
    cancelLens: () => {
      if (lensRaf) cancelAnimationFrame(lensRaf);
      lensRaf = 0;
    }
  };
  setX(0);
  return { destroy: destroySlideToConfirm };
}

/* --------------------------------------------------------------------------
   5.5 隐藏浮层 inert 同步（退出过渡 160ms 内阻止焦点漏入）
   -------------------------------------------------------------------------- */
const OVERLAY_SELECTOR = '.modal-backdrop, .command-palette-overlay';
let overlayInertObserver = null;

export function syncOverlayInert(overlay) {
  if (!overlay) return;
  const hidden = overlay.classList.contains('hidden');
  if (hidden) {
    if (typeof overlay.contains === 'function' && overlay.contains(document.activeElement)) {
      try { document.activeElement.blur?.(); } catch {}
    }
    overlay.setAttribute('inert', '');
    overlay.inert = true;
  } else {
    overlay.removeAttribute('inert');
    overlay.inert = false;
  }
}

export function bindOverlayInert() {
  if (typeof document === 'undefined') return;
  const applyAll = root => {
    root.querySelectorAll?.(OVERLAY_SELECTOR).forEach(syncOverlayInert);
  };
  applyAll(document);
  if (overlayInertObserver || typeof MutationObserver === 'undefined') return;
  overlayInertObserver = new MutationObserver(mutations => {
    mutations.forEach(m => {
      if (m.type === 'attributes' && m.target?.matches?.(OVERLAY_SELECTOR)) syncOverlayInert(m.target);
      else if (m.type === 'childList') m.addedNodes?.forEach(node => { if (node.nodeType === 1) applyAll(node); });
    });
  });
  overlayInertObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
}

/* --------------------------------------------------------------------------
   6. 初始化入口
   -------------------------------------------------------------------------- */
let glassInitialized = false;

export function initLiquidGlass() {
  if (glassInitialized || typeof document === 'undefined') return;
  glassInitialized = true;
  if (!supportsSvgBackdropRefraction()) {
    logEvent('degrade', '当前环境不支持 SVG backdrop 折射，已降级常规毛玻璃', { level: 'info' });
  }
  bindLiquidButtons();
  enhanceLiquidControls(document);
  enhanceGlassTabs(document.getElementById('searchEngineTabs'));
  enhanceDockTabs(document.getElementById('spaceDockBar'));
  bindOverlayInert();
}
