/* ==========================================================================
   Liquid Glass 子模块：玻璃开关 / 滑块 / 分段标签 / Dock 指示器与观察者生命周期
   ========================================================================== */

import { clamp, applyRefraction } from './refraction.js';
import { bindLiquidButtons } from './spring-buttons.js';

const controlObservers = new WeakMap();

/** 释放某个容器上由 enhanceLiquidControls 创建的全部 ResizeObserver */
export function disconnectLiquidControls(root) {
  const list = controlObservers.get(root);
  if (!list) return;
  list.forEach(ro => {
    try { ro.disconnect(); } catch {}
  });
  controlObservers.delete(root);
}

function trackControlObserver(root, ro) {
  if (!root || typeof root !== 'object') return;
  let list = controlObservers.get(root);
  if (!list) {
    list = [];
    controlObservers.set(root, list);
  }
  list.push(ro);
}

/* ---------- 玻璃开关 / 玻璃滑块（渐进增强原生表单控件） ---------- */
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

/* ---------- 玻璃分段标签（搜索引擎 / 数据中心页签指示器） ---------- */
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

/* ---------- 空间 Dock 玻璃滑块指示器（Travel：边缘折射 + 弹簧过冲） ---------- */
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
    if (!active) {
      indicator.style.opacity = '0';
      return;
    }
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
