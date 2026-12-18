/* ==========================================================================
   本地可观测性：环形诊断日志缓冲区（最近 50 条）与脱敏诊断报告
   - 零依赖，页面与后台均可复用
   - 自动抹除 GitHub Token、Gist ID、URL 私有查询参数与敏感字段
   ========================================================================== */

export const DIAG_LOG_LIMIT = 50;

const buffer = [];
let seq = 0;
let activeContext = 'page';

const TOKEN_PATTERNS = [
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /gh[pousr]_[A-Za-z0-9_]{20,}/g,
  /Bearer\s+[A-Za-z0-9._-]{12,}/gi
];
const GIST_URL_RE = /https?:\/\/(?:api\.github\.com\/gists\/[^\s"'<>]+|gist\.github\.com\/[^\s"'<>]+)/gi;
const URL_RE = /https?:\/\/[^\s"'<>]+/gi;
const LONG_HEX_RE = /\b[a-f0-9]{20,40}\b/gi;
const SENSITIVE_KEY_RE = /^(token|access_?token|refresh_?token|secret|password|authorization|gist_?id|credential)$/i;

function maskUrl(raw) {
  try {
    const u = new URL(raw);
    u.username = '';
    u.password = '';
    const keys = Array.from(u.searchParams.keys());
    keys.forEach(k => u.searchParams.set(k, '***'));
    u.hash = '';
    let out = u.toString();
    out = out.replace(/(\/gists\/)[^/?#]+/i, '$1[REDACTED_GIST_ID]');
    out = out.replace(/(gist\.github\.com\/[^/]+\/)[^/?#]+/i, '$1[REDACTED_GIST_ID]');
    return out;
  } catch {
    return '[REDACTED_URL]';
  }
}

/** 文本脱敏：Token / Gist URL / 查询参数 / 长十六进制 ID */
export function sanitizeText(input) {
  let text = String(input ?? '');
  for (const re of TOKEN_PATTERNS) text = text.replace(re, '[REDACTED_TOKEN]');
  text = text.replace(GIST_URL_RE, m => maskUrl(m));
  text = text.replace(URL_RE, m => maskUrl(m));
  text = text.replace(LONG_HEX_RE, '[REDACTED_ID]');
  return text;
}

/** 递归脱敏对象/数组中的敏感字段 */
export function sanitizeValue(value, depth = 0) {
  if (depth > 4) return '[TRUNCATED]';
  if (value == null) return value;
  if (typeof value === 'string') return sanitizeText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map(v => sanitizeValue(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    Object.entries(value).forEach(([k, v]) => {
      out[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : sanitizeValue(v, depth + 1);
    });
    return out;
  }
  return String(value);
}

/** 设置当前运行上下文的日志来源（页面默认 page，Service Worker 入口设为 background） */
export function setDiagnosticContext(ctx) {
  activeContext = ctx === 'background' ? 'background' : 'page';
}

/** 追加一条诊断事件（保留最近 DIAG_LOG_LIMIT 条） */
export function logEvent(category, message, { level = 'info', meta = null, context = activeContext } = {}) {
  const entry = {
    seq: ++seq,
    ts: Date.now(),
    level: ['debug', 'info', 'warn', 'error'].includes(level) ? level : 'info',
    category: String(category || 'general'),
    message: String(message || ''),
    context: context === 'background' ? 'background' : 'page',
    meta: meta && typeof meta === 'object' ? meta : null
  };
  buffer.push(entry);
  while (buffer.length > DIAG_LOG_LIMIT) buffer.shift();
  return entry;
}

export function getDiagnostics() {
  return buffer.map(e => ({ ...e, meta: e.meta ? sanitizeValue(e.meta) : null }));
}

/** 合并页面与后台日志：标记 context、按时间戳排序并保留最新 limit 条，输出前再次脱敏 */
export function mergeDiagnostics(pageLogs = [], backgroundLogs = [], { limit = 100 } = {}) {
  const normalize = (entry, fallbackContext) => {
    if (!entry || typeof entry !== 'object') return null;
    const clean = sanitizeValue({
      ...entry,
      context: entry.context === 'background' || entry.context === 'page' ? entry.context : fallbackContext
    });
    return {
      seq: typeof entry.seq === 'number' ? entry.seq : 0,
      ts: typeof entry.ts === 'number' ? entry.ts : 0,
      level: ['debug', 'info', 'warn', 'error'].includes(entry.level) ? entry.level : 'info',
      category: String(clean.category || 'general'),
      message: String(clean.message || ''),
      context: clean.context,
      meta: clean.meta && typeof clean.meta === 'object' ? clean.meta : null
    };
  };
  const merged = [
    ...(Array.isArray(pageLogs) ? pageLogs : []).map(e => normalize(e, 'page')),
    ...(Array.isArray(backgroundLogs) ? backgroundLogs : []).map(e => normalize(e, 'background'))
  ].filter(Boolean);
  merged.sort((a, b) => (a.ts - b.ts) || (a.seq - b.seq));
  return merged.slice(-Math.max(1, limit));
}

export function clearDiagnostics() {
  buffer.length = 0;
}

export function getDiagnosticCount() {
  return buffer.length;
}

/** 生成脱敏诊断报告（返回可下载的 JSON 字符串） */
export function formatDiagnosticReport(context = {}) {
  const limit = Number.isFinite(context.logLimit) ? context.logLimit : 100;
  const mergedLogs = mergeDiagnostics(getDiagnostics(), context.backgroundLogs || [], { limit });
  const report = {
    report: 'personal-workspace-diagnostics',
    generatedAt: new Date().toISOString(),
    appVersion: context.appVersion || 'unknown',
    schemaVersion: context.schemaVersion ?? null,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
    platform: context.platform || (typeof navigator !== 'undefined' ? navigator.platform : ''),
    storageMode: context.storageMode || 'unknown',
    counts: sanitizeValue(context.counts || {}),
    settings: sanitizeValue(context.settings || {}),
    logLimit: limit,
    logs: mergedLogs.map(entry => sanitizeValue(entry))
  };
  // 最终输出前再做一次整体脱敏兜底（防止调用方注入未脱敏字段）
  const finalReport = sanitizeValue({ ...report, logs: report.logs });
  finalReport.logs = report.logs;
  finalReport.settings = report.settings;
  finalReport.counts = report.counts;
  return JSON.stringify(finalReport, null, 2);
}
