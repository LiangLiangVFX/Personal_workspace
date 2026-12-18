/* ==========================================================================
   Liquid Glass 子模块：SVG 位移图实时折射引擎与降级判定
   - 纯函数 buildDisplacementMapPixels 可单测
   - 位移图与滤镜按「宽 x 高 x 圆角」缓存（LRU 32）
   - 非 Chromium / 减少动态效果 / 降低透明度 时回退常规毛玻璃
   ========================================================================== */

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function prefersReducedTransparency() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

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

/** 生成圆角矩形边缘折射位移图（R=X 位移 / G=Y 位移，128 为中性，边缘向内弯折） */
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
