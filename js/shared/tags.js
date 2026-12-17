/* ==========================================================================
   书签多维标签工具（纯函数，前后台/测试共用）
   ========================================================================== */

export const MAX_BOOKMARK_TAGS = 8;
const MAX_TAG_LENGTH = 24;

/** 规范化标签输入：支持数组或逗号/换行分隔字符串，去 # 前缀、去重、限长、最多 8 个 */
export function normalizeTags(input) {
  const arr = Array.isArray(input) ? input : String(input || '').split(/[,，\n]/);
  const out = [];
  const seen = new Set();
  for (const raw of arr) {
    const t = String(raw || '').trim().replace(/^#+/, '').trim().slice(0, MAX_TAG_LENGTH);
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= MAX_BOOKMARK_TAGS) break;
  }
  return out;
}

/** 解析搜索词中的 #tag 标记与其余普通关键词 */
export function parseTagQuery(query) {
  const tokens = String(query || '').trim().split(/\s+/).filter(Boolean);
  const tags = [];
  const rest = [];
  tokens.forEach(tk => {
    if (tk.startsWith('#') && tk.length > 1) tags.push(tk.slice(1).toLowerCase());
    else rest.push(tk);
  });
  return { tags, rest };
}
