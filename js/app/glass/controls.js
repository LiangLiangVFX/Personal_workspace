/* ==========================================================================
   Liquid Glass 子模块：弹簧物理 / 指针高光 / 主按钮 / 分段标签 / Dock / 开关滑块
   ========================================================================== */
import { clamp, prefersReducedMotion, applyRefraction } from './refraction.js';
/** 轻量阻尼弹簧（数值积分），用于按钮按压与橡皮筋回弹 */
export class Spring {
  constructor(value = 0, { stiffness = 380, damping = 26, mass = 1 } = {}) {
    this.value = value; this.velocity = 0; this.target = value;
    this.stiffness = stiffness; this.damping = damping; this.mass = mass;
  }
  step(dt) {
    const clampedDt = Math.min(0.032, Math.max(0, dt));
    const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
    this.velocity += (force / this.mass) * clampedDt;
    this.value += this.velocity * clampedDt;
    return this.value;
  }
  get settled() { return Math.abs(this.value - this.target) < 0.0005 && Math.abs(this.velocity) < 0.001; }
}
/* ---------- 1. 主按钮弹簧按压 / 可拖拽回弹（事件委托） ---------- */
const buttonStates = new WeakMap();
const controlObservers = new WeakMap();
let buttonsBound = false;
/** 释放某个容器上由 enhanceLiquidControls 创建的全部 ResizeObserver */
export function disconnectLiquidControls(root) {
  const list = controlObservers.get(root);
  if (!list) return;
  list.forEach(ro => { try { ro.disconnect(); } catch {} });
  controlObservers.delete(root);
}
function trackControlObserver(root, ro) {
  if (!root || typeof root !== 'object') return;
  let list = controlObservers.get(root);
  if (!list) { list = []; controlObservers.set(root, list); }
  list.push(ro);
}
function getButtonState(el) {
  let st = buttonStates.get(el);
  if (!st) {
    st = {
      sx: new Spring(1, { stiffness: 430, damping: 22 }), sy: new Spring(1, { stiffness: 360, damping: 24 }),
      px: new Spring(0, { stiffness: 260, damping: 18 }), py: new Spring(0, { stiffness: 260, damping: 18 }),
      raf: 0, pressing: false, dragging: false, hover: false, pointerId: null,
      startX: 0, startY: 0, moved: 0, suppressClick: false, rect: null
    };
    buttonStates.set(el, st);
  }
  return st;
}
function runButtonLoop(el, st) {
  if (st.raf) return;
  if (prefersReducedMotion()) { el.style.transform = ''; return; }
  let last = performance.now();
  const tick = now => {
    const dt = (now - last) / 1000;
    last = now;
    st.sx.step(dt); st.sy.step(dt); st.px.step(dt); st.py.step(dt);
    let scaleX = st.sx.value;
    let scaleY = st.sy.value;
    if (st.dragging) {
      const stretch = Math.min(0.12, Math.hypot(st.px.value, st.py.value) / 150);
      scaleX *= 1 + stretch;
      scaleY *= 1 + stretch * 0.55;
    }
    el.style.transform = `translate3d(${st.px.value.toFixed(2)}px, ${st.py.value.toFixed(2)}px, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`;
    if (st.sx.settled && st.sy.settled && st.px.settled && st.py.settled) {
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
  return btn && !btn.disabled ? btn : null;
}
/* ---------- 指针高光：rAF 合并节流 + 表面/尺寸缓存 + 触屏跳过 ---------- */
const SPECULAR_SELECTOR = '.modal-backdrop .specular-card, #commandPalette .specular-card, #accentColorPopover, #recentVisitsPopover, #cardContextMenu, #toastContainer .toast-animate, button.theme-solid-bg, button[data-lg-btn], .lg-tabs';
let hoverSurface = null;
let hoverRect = null;
let hoverRectDirty = false;
let specularRaf = 0;
let pendingSpecular = null;
let activePress = null;
function setHoverSurface(surface) {
  if (surface === hoverSurface) return;
  hoverSurface = surface;
  hoverRect = surface ? surface.getBoundingClientRect() : null;
  hoverRectDirty = false;
}
function markHoverRectDirty() {
  if (hoverSurface) hoverRectDirty = true;
}
function applySpecular() {
  specularRaf = 0;
  const point = pendingSpecular;
  pendingSpecular = null;
  if (!point || !hoverSurface) return;
  if (hoverRectDirty || !hoverRect) {
    if (hoverSurface.isConnected === false) { setHoverSurface(null); return; }
    hoverRect = hoverSurface.getBoundingClientRect();
    hoverRectDirty = false;
  }
  if (!hoverRect || hoverRect.width <= 0 || hoverRect.height <= 0) return;
  hoverSurface.style.setProperty('--lg-x', `${(((point.x - hoverRect.left) / hoverRect.width) * 100).toFixed(1)}%`);
  hoverSurface.style.setProperty('--lg-y', `${(((point.y - hoverRect.top) / hoverRect.height) * 100).toFixed(1)}%`);
}
function scheduleSpecular(e) {
  if (e.pointerType === 'touch' || !hoverSurface) return;
  pendingSpecular = { x: e.clientX, y: e.clientY };
  if (!specularRaf) specularRaf = requestAnimationFrame(applySpecular);
}
export function bindLiquidButtons() {
  if (buttonsBound || typeof document === 'undefined') return;
  buttonsBound = true;
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    setHoverSurface(e.target?.closest?.(SPECULAR_SELECTOR) || null);
    const btn = findLiquidButton(e.target);
    if (!btn) return;
    const st = getButtonState(btn);
    if (st.hover) return;
    st.hover = true;
    if (prefersReducedMotion()) return;
    st.sx.target = 1.045; st.sy.target = 1.03;
    runButtonLoop(btn, st);
  });
  document.addEventListener('pointerout', e => {
    const btn = findLiquidButton(e.target);
    if (!btn) return;
    if (e.relatedTarget && btn.contains(e.relatedTarget)) return;
    const st = getButtonState(btn);
    st.hover = false;
    if (st.pressing) return;
    st.sx.target = 1; st.sy.target = 1;
    runButtonLoop(btn, st);
  });
  document.addEventListener('pointerdown', e => {
    const btn = findLiquidButton(e.target);
    if (!btn) return;
    const st = getButtonState(btn);
    st.pressing = true; st.dragging = false; st.pointerId = e.pointerId;
    st.startX = e.clientX; st.startY = e.clientY; st.moved = 0; st.suppressClick = false;
    st.rect = btn.getBoundingClientRect();
    activePress = { btn, st };
    if (prefersReducedMotion()) return;
    st.sx.target = 1.07; st.sy.target = 1.07;
    runButtonLoop(btn, st);
  });
  document.addEventListener('pointermove', e => {
    scheduleSpecular(e);
    if (!activePress) return;
    const { btn, st } = activePress;
    if (!st.pressing || (st.pointerId !== null && e.pointerId !== st.pointerId)) return;
    const dist = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
    st.moved = Math.max(st.moved, dist);
    if (!st.dragging && dist > 5 && btn.hasAttribute('data-lg-pull') && e.pointerType !== 'touch') {
      st.dragging = true;
      btn.classList.add('lg-pulling');
    }
    if (st.dragging) {
      const rect = st.rect || (st.rect = btn.getBoundingClientRect());
      const maxPull = clamp(rect.width * 0.05, 6, 12);
      st.px.target = clamp(e.clientX - st.startX, -maxPull, maxPull);
      st.py.target = clamp(e.clientY - st.startY, -maxPull, maxPull);
      runButtonLoop(btn, st);
    }
  });
  const releaseButton = e => {
    const release = el => {
      const st = buttonStates.get(el);
      if (!st || !st.pressing || (st.pointerId !== null && st.pointerId !== e.pointerId)) return;
      st.pressing = false; st.dragging = false; st.rect = null;
      if (st.moved > 6) st.suppressClick = true;
      st.px.target = 0; st.py.target = 0;
      st.sx.target = st.hover ? 1.045 : 1; st.sy.target = st.hover ? 1.03 : 1;
      if (prefersReducedMotion()) {
        el.style.transform = '';
        el.classList.remove('lg-pulling');
      } else {
        runButtonLoop(el, st);
      }
    };
    activePress = null;
    document.querySelectorAll('.lg-pulling').forEach(release);
    document.querySelectorAll('button.theme-solid-bg, button[data-lg-btn]').forEach(release);
  };
  document.addEventListener('pointerup', releaseButton);
  document.addEventListener('pointercancel', releaseButton);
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
  document.addEventListener('scroll', markHoverRectDirty, true);
  if (typeof window !== 'undefined') window.addEventListener('resize', markHoverRectDirty, { passive: true });
}
/* ---------- 2. 玻璃开关 / 玻璃滑块（渐进增强原生表单控件） ---------- */
export function enhanceLiquidControls(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  disconnectLiquidControls(root);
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
    input.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') setPressing(true); });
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
      trackControlObserver(root, ro);
    }
    sync();
  });
}
/* ---------- 3. 玻璃分段标签（搜索引擎 / 数据中心页签指示器） ---------- */
export function enhanceGlassTabs(container, { itemSelector = '.engine-tab', activeClass = 'engine-tab-active' } = {}) {
  if (!container || typeof document === 'undefined') return null;
  if (container.dataset.lgTabsReady === '1') {
    if (typeof container._lgTabsPosition === 'function') container._lgTabsPosition();
    return { position: container._lgTabsPosition || (() => {}) };
  }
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
  container._lgTabsPosition = position;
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
/* ---------- 3.5 空间 Dock 玻璃滑块指示器（Travel：边缘折射 + 弹簧过冲） ---------- */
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
    const active = container.querySelector('.dock-item-active');
    if (!active) { indicator.style.opacity = '0'; return; }
    indicator.style.opacity = '1';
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
  container._lgDockPosition = position;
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
/** 初始化玻璃控件（由门面在 DOMContentLoaded 后调用） */
export function initGlassControls(root = document) {
  if (!root) return;
  bindLiquidButtons();
  enhanceLiquidControls(root);
  enhanceGlassTabs(root.getElementById('searchEngineTabs'));
  enhanceDockTabs(root.getElementById('spaceDockBar'));
}
