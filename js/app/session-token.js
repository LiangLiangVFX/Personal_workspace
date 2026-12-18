/* ==========================================================================
   会话态 Token 存储（仅当前浏览器会话有效，关闭后由 chrome.storage.session 自动清除）
   - 扩展环境：chrome.storage.session
   - 网页降级环境：sessionStorage
   ========================================================================== */

import { KEYS } from '../shared/constants.js';

function hasChromeSession() {
  return typeof chrome !== 'undefined' && !!chrome.storage && !!chrome.storage.session;
}

export async function readSessionToken() {
  try {
    if (hasChromeSession()) {
      const res = await chrome.storage.session.get(KEYS.sessionToken);
      return typeof res?.[KEYS.sessionToken] === 'string' ? res[KEYS.sessionToken] : '';
    }
    if (typeof sessionStorage !== 'undefined') return sessionStorage.getItem(KEYS.sessionToken) || '';
  } catch {}
  return '';
}

export async function writeSessionToken(token) {
  const value = typeof token === 'string' ? token : '';
  try {
    if (hasChromeSession()) {
      if (value) await chrome.storage.session.set({ [KEYS.sessionToken]: value });
      else await chrome.storage.session.remove(KEYS.sessionToken);
      return true;
    }
    if (typeof sessionStorage !== 'undefined') {
      if (value) sessionStorage.setItem(KEYS.sessionToken, value);
      else sessionStorage.removeItem(KEYS.sessionToken);
      return true;
    }
  } catch {}
  return false;
}

export async function clearSessionToken() {
  return writeSessionToken('');
}
