/* ==========================================================================
   Liquid Glass 子模块：弹簧物理 / 指针高光 / 主按钮悬停呼吸与按压回弹
   ========================================================================== */

import { clamp, prefersReducedMotion } from './refraction.js';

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
      suppressClick: false,
      rect: null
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
    if (hoverSurface.isConnected === false) {
      setHoverSurface(null);
      return;
    }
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
      st.sx.target = st.hover ? 1.045 : 1;
      st.sy.target = st.hover ? 1.03 : 1;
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
