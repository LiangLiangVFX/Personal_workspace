/* ==========================================================================
   后台域：地址栏 omnibox "ws" 拼音/多词直搜书签
   ========================================================================== */

import { KEYS } from '../shared/constants.js';
import { canonicalUrlKey, escapeXml } from '../shared/url-utils.js';
import { getPinyinInitials } from '../shared/pinyin.js';
import { openOrFocusWorkspace } from './workspace.js';

let omniboxSearchSeq = 0;

export function bindOmniboxListeners() {
  chrome.omnibox.setDefaultSuggestion({
    description: '在个人效率工作台中搜索书签（支持拼音首字母与多词空格组合）: <match>%s</match>'
  });

  chrome.omnibox.onInputChanged.addListener(async (text, suggest) => {
    const reqSeq = ++omniboxSearchSeq;
    const rawQ = (text || '').trim().toLowerCase();
    const tokens = rawQ ? rawQ.split(/\s+/).filter(Boolean) : [];
    const saved = await chrome.storage.local.get([KEYS.bookmarks, KEYS.recentVisits, KEYS.visitStats]);
    if (reqSeq !== omniboxSearchSeq) return;
    const bms = Array.isArray(saved[KEYS.bookmarks]) ? saved[KEYS.bookmarks] : [];
    const visits = Array.isArray(saved[KEYS.recentVisits]) ? saved[KEYS.recentVisits] : [];
    const visitCountMap = new Map(visits.map(v => [v.id, v.count || 1]));
    const visitStats = (saved[KEYS.visitStats] && typeof saved[KEYS.visitStats] === 'object') ? saved[KEYS.visitStats] : {};
    const visitCountFor = b => Math.max(
      Number(visitStats[canonicalUrlKey(b.url)]?.count) || 0,
      visitCountMap.get(b.id) || 0,
      Number(b.visits) || 0
    );

    const scored = bms
      .map(b => {
        const title = (b.title || '').toLowerCase();
        const desc = (b.desc || '').toLowerCase();
        const url = (b.url || '').toLowerCase();
        const group = (b.group || '').toLowerCase();
        const titlePy = getPinyinInitials(b.title || '');
        const descPy = getPinyinInitials(b.desc || '');
        const groupPy = getPinyinInitials(b.group || '');

        let score = 0;
        if (tokens.length === 0) {
          score = (b.pinned ? 50 : 0) + visitCountFor(b) * 5;
        } else {
          for (const tk of tokens) {
            let tkScore = 0;
            if (title === tk) tkScore += 200;
            else if (title.startsWith(tk)) tkScore += 140;
            else if (title.includes(tk)) tkScore += 100;
            else if (titlePy.includes(tk)) tkScore += 85;

            if (url.includes(tk)) tkScore += 65;
            if (desc.includes(tk) || group.includes(tk)) tkScore += 35;
            else if (descPy.includes(tk) || groupPy.includes(tk)) tkScore += 25;

            if (tkScore === 0) return null;
            score += tkScore;
          }
          score += Math.min(50, visitCountFor(b) * 5) + (b.pinned ? 15 : 0);
        }
        return score > 0 ? { b, score } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);

    const seenUrls = new Set();
    const suggestions = [];
    for (const { b } of scored) {
      if (!b.url || seenUrls.has(b.url)) continue;
      seenUrls.add(b.url);
      suggestions.push({
        content: b.url,
        description: `${escapeXml(b.title)} <dim>- ${escapeXml((b.desc || b.url).slice(0, 60))}</dim>`
      });
      if (suggestions.length >= 8) break;
    }
    suggest(suggestions);
  });

  chrome.omnibox.onInputEntered.addListener(async (text, disposition) => {
    const val = (text || '').trim();
    if (/^https?:\/\//i.test(val)) {
      if (disposition === 'currentTab') {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id) await chrome.tabs.update(tab.id, { url: val });
        else await chrome.tabs.create({ url: val });
      } else if (disposition === 'newBackgroundTab') {
        await chrome.tabs.create({ url: val, active: false });
      } else {
        await chrome.tabs.create({ url: val, active: true });
      }
    } else {
      await openOrFocusWorkspace(val);
    }
  });
}
