/* ==========================================================================
   浏览器导出的 bookmarks.html（Netscape Bookmark 格式）零依赖解析器
   支持 <DT><H3> 文件夹嵌套与 <DT><A HREF> 书签，自动处理 HTML 实体与非法协议过滤
   ========================================================================== */

import { canonicalUrlKey, sanitizeUrl } from '../../shared/url-utils.js';

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–'
};

export function decodeHtmlEntities(str) {
  return String(str || '').replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, code) => {
    const key = code.toLowerCase();
    try {
      if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
      if (key.startsWith('#')) return String.fromCodePoint(parseInt(key.slice(1), 10));
    } catch {
      return m;
    }
    return key in NAMED_ENTITIES ? NAMED_ENTITIES[key] : m;
  });
}

function stripTags(str) {
  return String(str || '').replace(/<[^>]*>/g, '');
}

const TOKEN_RE = /<DT>\s*<H3\b[^>]*>([\s\S]*?)<\/H3>|<DT>\s*<A\b([^>]*)>([\s\S]*?)<\/A>|<DL\b[^>]*>|<\/DL>/gi;

/**
 * 解析 Netscape Bookmark HTML 文本，返回扁平书签列表：
 * [{ title, url, folder, folderPath }]
 */
export function parseBookmarksHtml(htmlText) {
  const out = [];
  if (!htmlText || typeof htmlText !== 'string') return out;

  const stack = [];
  let pendingFolder = null;
  let m;
  TOKEN_RE.lastIndex = 0;

  while ((m = TOKEN_RE.exec(htmlText)) !== null) {
    const tok = m[0];
    if (/^<DL\b/i.test(tok)) {
      stack.push(pendingFolder);
      pendingFolder = null;
    } else if (/^<\/DL/i.test(tok)) {
      stack.pop();
      pendingFolder = null;
    } else if (m[1] !== undefined) {
      const name = decodeHtmlEntities(stripTags(m[1])).replace(/\s+/g, ' ').trim();
      pendingFolder = name || null;
    } else if (m[3] !== undefined) {
      const attrs = m[2] || '';
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '';
      const href = decodeHtmlEntities(rawHref).trim();
      const safeUrl = sanitizeUrl(href);
      if (!safeUrl) continue;
      const title = decodeHtmlEntities(stripTags(m[3])).replace(/\s+/g, ' ').trim() || safeUrl;
      const folders = stack.filter(Boolean);
      const folder = folders.length > 0 ? folders[folders.length - 1] : '未分类';
      out.push({ title, url: safeUrl, folder, folderPath: folders });
    }
  }
  return out;
}

/** 与现有书签去重并过滤文件内重复项 */
export function filterNewBookmarks(parsedItems, existingBookmarks) {
  const existing = new Set(
    (Array.isArray(existingBookmarks) ? existingBookmarks : []).map(b => canonicalUrlKey(b.url))
  );
  const seen = new Set();
  const fresh = [];
  let skippedExisting = 0;
  let skippedDuplicate = 0;
  const items = Array.isArray(parsedItems) ? parsedItems : [];
  items.forEach(item => {
    if (!item || !item.url) return;
    const key = canonicalUrlKey(item.url);
    if (!key) return;
    if (existing.has(key)) { skippedExisting++; return; }
    if (seen.has(key)) { skippedDuplicate++; return; }
    seen.add(key);
    fresh.push(item);
  });
  return { fresh, skippedExisting, skippedDuplicate, total: items.length };
}
