/* ==========================================================================
   前后台共享 URL、安全校验与文本转义工具
   ========================================================================== */

export function generateId(prefix = 'bm') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeUrl(url) {
  return (url || '').trim().replace(/\/$/, '').toLowerCase();
}

export function getOriginAndPath(url) {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).replace(/\/$/, '').toLowerCase();
  } catch {
    return '';
  }
}

export function extractDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

// 常见营销/追踪参数：比较与去重时剔除，避免同一页面因参数不同被重复收录。
// 注意：不包含 ref / igshid 等可能承载业务语义的参数（如 GitHub、文档站的 ?ref=），避免误判重复。
const TRACKING_PARAM_RE = /^(utm_.+|spm|fbclid|gclid|dclid|msclkid|mc_cid|vd_source)$/i;

export function stripTrackingParams(search) {
  const raw = String(search || '').replace(/^\?/, '');
  if (!raw) return '';
  const params = new URLSearchParams(raw);
  let removed = false;
  Array.from(params.keys()).forEach(k => {
    if (TRACKING_PARAM_RE.test(k)) {
      params.delete(k);
      removed = true;
    }
  });
  if (!removed) return search.toLowerCase();
  const rest = params.toString();
  return rest ? `?${rest.toLowerCase()}` : '';
}

export function canonicalUrlKey(url) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '').toLowerCase() +
      u.pathname.replace(/\/+$/, '').toLowerCase() +
      stripTrackingParams(u.search);
  } catch {
    return normalizeUrl(url);
  }
}

const LOCAL_HOST_SUFFIXES = ['.local', '.lan', '.home', '.internal', '.corp', '.localhost', '.localdomain'];

/**
 * 统一内网/本地地址判断：
 * - 私有 IPv4（10/8、172.16/12、192.168/16、127/8、169.254/16、0/8）
 * - IPv6 回环 / ULA(fc00::/7) / 链路本地(fe80::/10) / IPv4 映射
 * - 无点号的单标签主机名（nas / gitlab / localhost）
 * - 常见内网保留后缀（.local / .lan / .home / .internal / .corp / .localhost / .localdomain）
 */
export function isPrivateOrLocalUrl(rawUrlOrHost) {
  if (!rawUrlOrHost) return true;
  let host = String(rawUrlOrHost).trim().toLowerCase();
  if (!host) return true;
  if (/^https?:\/\//i.test(host)) {
    try { host = new URL(host).hostname.toLowerCase(); } catch { return true; }
  } else {
    host = host.replace(/^\[|\]$/g, '');
    const hostPort = host.match(/^([^:]+):(\d+)$/);
    if (hostPort) host = hostPort[1];
  }
  host = host.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;
  if (host === 'localhost' || host === '::1' || host === '::' || host === '0.0.0.0') return true;
  if (LOCAL_HOST_SUFFIXES.some(suffix => host === suffix.slice(1) || host.endsWith(suffix))) return true;
  if (host.includes(':')) {
    const v6 = host.split('%')[0];
    if (v6 === '::1') return true;
    const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateOrLocalUrl(mapped[1]);
    if (/^f[cd][0-9a-f]{2}:/.test(v6)) return true; // fc00::/7 ULA
    if (/^fe[89ab][0-9a-f]:/.test(v6)) return true; // fe80::/10 link-local
    return false;
  }
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return true;
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172) {
    const second = parseInt(m172[1], 10);
    if (second >= 16 && second <= 31) return true;
  }
  // 无点号单标签主机名（如 http://nas:8080、http://gitlab）
  if (!host.includes('.')) return true;
  if (host.includes('hzpipeline.com')) return true;
  return false;
}

/** 向后兼容旧导出名 */
export const isPrivateHostOrUrl = isPrivateOrLocalUrl;

export function sanitizeUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '';
  } catch {
    return '';
  }
}

export function sanitizeImageSrc(src) {
  const raw = String(src || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return sanitizeUrl(raw);
  if (/^data:image\/(png|jpeg|jpg|webp|gif|x-icon|vnd\.microsoft\.icon|svg\+xml)[;,]/i.test(raw)) {
    return raw;
  }
  return '';
}

export function sanitizeBookmarksList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(b => b && typeof b === 'object')
    .map(b => {
      const safeUrl = sanitizeUrl(b.url);
      if (!safeUrl) return null;
      const clean = { ...b, url: safeUrl };
      if (b.customIcon) {
        const safeIcon = sanitizeImageSrc(b.customIcon);
        if (safeIcon) clean.customIcon = safeIcon;
        else delete clean.customIcon;
      }
      return clean;
    })
    .filter(Boolean);
}

export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
