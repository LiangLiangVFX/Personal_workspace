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
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);
    sync();
  });
}

/* --------------------------------------------------------------------------
   3. 玻璃分段标签（搜索引擎切换指示器，弹簧滑动）
   -------------------------------------------------------------------------- */
export function enhanceGlassTabs(container) {
  if (!container || container.dataset.lgTabsReady === '1') return null;
  const tabs = Array.from(container.querySelectorAll('.engine-tab'));
  if (tabs.length === 0) return null;
  container.dataset.lgTabsReady = '1';
  container.classList.add('lg-tabs');

  const indicator = document.createElement('span');
  indicator.className = 'lg-tab-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  container.insertBefore(indicator, container.firstChild);

  const position = () => {
    const active = container.querySelector('.engine-tab-active') || tabs[0];
    if (!active) return;
    const cRect = container.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    const x = aRect.left - cRect.left - container.clientLeft + container.scrollLeft;
    const y = aRect.top - cRect.top - container.clientTop + container.scrollTop;
    indicator.style.width = `${aRect.width}px`;
    indicator.style.height = `${aRect.height}px`;
    indicator.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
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
   4. WebGL2 折射透镜（滑动确认旋钮，渐进增强）
   -------------------------------------------------------------------------- */
function hexToRgb01(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return [0.31, 0.27, 0.9];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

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
  vec3 base = mix(uColorA, uColorB, smoothstep(-0.8, 0.8, p.x * 0.7 + p.y * 0.5));
  base += vec3(0.55, 0.62, 0.95) * smoothstep(0.85, 0.0, d1) * 0.55;
  base += vec3(0.92, 0.56, 0.82) * smoothstep(0.8, 0.0, d2) * 0.42;
  base += 0.05 * sin(p.y * 9.0 + uTime * 0.9);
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
  float ca = 0.05 * (0.35 + r2);
  vec3 col;
  col.r = env(baseP + refr.xy * ca).r;
  col.g = env(baseP).g;
  col.b = env(baseP - refr.xy * ca).b;

  vec2 lp = uPointer * 0.8 + vec2(-0.35, 0.42);
  float spec = pow(max(0.0, dot(n, normalize(vec3(lp, 0.85)))), 16.0);
  float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 2.0);
  col += vec3(1.0) * spec * 0.8;
  col += mix(uColorA, vec3(1.0), 0.6) * rim * 0.45;
  col = mix(col, vec3(1.0), uProgress * 0.22);

  float alpha = inside * clamp(0.74 + rim * 0.35, 0.0, 1.0);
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

  let css = null;
  try {
    css = typeof getComputedStyle === 'function' ? getComputedStyle(document.body) : null;
  } catch {
    css = null;
  }
  const colorA = hexToRgb01(css ? (css.getPropertyValue('--accent-fill').trim() || css.getPropertyValue('--accent').trim()) : '');
  const colorB = hexToRgb01(css ? (css.getPropertyValue('--accent-sec-fill').trim() || css.getPropertyValue('--accent-sec').trim()) : '');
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
        <span class="lg-slide-knob-icon">→</span>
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
  const pointerTarget = { x: 0, y: 0 };
  const pointerSmooth = { x: 0, y: 0 };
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
  let raf = 0;
  const drawLens = () => {
    if (!lens) return;
    lens.draw(prefersReducedMotion() ? pointerTarget : pointerSmooth, lensTime, completed ? 1 : progress());
  };
  let lensTime = 0;

  const complete = () => {
    if (completed) return;
    completed = true;
    dragging = false;
    knob.classList.remove('is-springing');
    root.classList.add('is-complete');
    knob.classList.add('is-complete');
    labelEl.textContent = '已确认 ✓';
    knobIcon.textContent = '✓';
    setX(maxX());
    drawLens();
    if (typeof onConfirm === 'function') onConfirm();
  };

  const snapBack = () => {
    if (completed) return;
    knob.classList.add('is-springing');
    setX(0);
    clearTimeout(springTimer);
    springTimer = setTimeout(() => knob.classList.remove('is-springing'), 480);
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
    // 透镜光源跟随指针（相对旋钮中心归一化）
    const rect = knob.getBoundingClientRect();
    if (rect.width > 0) {
      pointerTarget.x = clamp(((e.clientX - (rect.left + rect.width / 2)) / rect.width) * 2, -1, 1);
      pointerTarget.y = clamp(-((e.clientY - (rect.top + rect.height / 2)) / rect.height) * 2, -1, 1);
      if (lens && prefersReducedMotion()) drawLens();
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
      else drawLens();
    } else if (e.key === 'End') {
      e.preventDefault();
      complete();
    } else if (e.key === 'Home' || e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      knob.classList.add('is-springing');
      setX(0);
      drawLens();
    }
  });

  if (lens) {
    knob.classList.add('has-lens');
    if (prefersReducedMotion()) {
      drawLens();
    } else {
      let last = performance.now();
      const tick = now => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        lensTime += dt;
        const k = Math.min(1, dt * 8);
        pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * k;
        pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * k;
        lens.draw(pointerSmooth, lensTime, completed ? 1 : progress());
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
  }

  slideSession = { wrap: container, lens, raf, cleanup };
  setX(0);
  return { destroy: destroySlideToConfirm };
}

/* --------------------------------------------------------------------------
   6. 初始化入口
   -------------------------------------------------------------------------- */
let glassInitialized = false;

export function initLiquidGlass() {
  if (glassInitialized || typeof document === 'undefined') return;
  glassInitialized = true;
  bindLiquidButtons();
  enhanceLiquidControls(document);
  enhanceGlassTabs(document.getElementById('searchEngineTabs'));
}
