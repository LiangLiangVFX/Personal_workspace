/* ==========================================================================
   Liquid Glass 子模块：破坏性滑动确认条与 WebGL2 折射透镜（按需懒加载）
   - 中性清透玻璃 + 暗红警报光泽，低色散，静止时零 rAF
   - 无 WebGL2 时自动降级为 CSS 玻璃球，交互与键盘操作不受影响
   ========================================================================== */

import { clamp, prefersReducedMotion } from './refraction.js';
import { logEvent } from '../../shared/diagnostics.js';
import { icon } from '../../shared/svg-icons.js';

// 模块按需加载标记（供 E2E 验证常规首页不解析 WebGL 模块）
if (typeof document !== 'undefined' && document.documentElement) {
  document.documentElement.dataset.lgLensModule = 'loaded';
}

function escapeAttr(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- 1. WebGL2 折射透镜渲染器 ---------- */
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
  gl.uniform3fv(uColorA, [0.70, 0.74, 0.80]);
  gl.uniform3fv(uColorB, [0.52, 0.10, 0.14]);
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

/* ---------- 2. 滑动确认条（破坏性操作防误触） ---------- */
let slideSession = null;

export function destroySlideToConfirm() {
  if (!slideSession) return;
  const s = slideSession;
  slideSession = null;
  if (s.cancelLens) s.cancelLens();
  if (s.lens) s.lens.destroy();
  s.cleanup.forEach(fn => { try { fn(); } catch {} });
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
    if (lens) lens.draw(prefersReducedMotion() ? pointerTarget : pointerSmooth, lensTime, completed ? 1 : progress());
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
    if (Math.abs(pointerTarget.x - pointerSmooth.x) < 0.002 && Math.abs(pointerTarget.y - pointerSmooth.y) < 0.002) {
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
