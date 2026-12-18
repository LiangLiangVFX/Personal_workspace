import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSessionToken, readSessionToken, writeSessionToken } from '../js/app/session-token.js';

test('chrome.storage.session 会话态 Token 读写与清除', async () => {
  const store = {};
  globalThis.chrome = {
    storage: {
      session: {
        async get(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of list) if (k in store) out[k] = store[k];
          return out;
        },
        async set(obj) { Object.assign(store, obj); },
        async remove(keys) { for (const k of (Array.isArray(keys) ? keys : [keys])) delete store[k]; }
      }
    }
  };
  assert.equal(await readSessionToken(), '');
  assert.equal(await writeSessionToken('ghp_session_token_1234567890'), true);
  assert.equal(await readSessionToken(), 'ghp_session_token_1234567890');
  assert.equal(await clearSessionToken(), true);
  assert.equal(await readSessionToken(), '');
  delete globalThis.chrome;
});

test('无 chrome.storage.session 时降级 sessionStorage，无 sessionStorage 时安全返回空', async () => {
  const map = new Map();
  globalThis.sessionStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k)
  };
  assert.equal(await writeSessionToken('tok_web_session'), true);
  assert.equal(await readSessionToken(), 'tok_web_session');
  assert.equal(await clearSessionToken(), true);
  assert.equal(await readSessionToken(), '');
  delete globalThis.sessionStorage;

  // 无任何存储环境时安全返回空 / false
  assert.equal(await readSessionToken(), '');
  assert.equal(await writeSessionToken('x'), false);
});
