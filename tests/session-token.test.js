import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSessionToken, readSessionToken, writeSessionToken } from '../js/app/session-token.js';
import { resolveBackgroundToken } from '../js/background/sync.js';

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

test('resolveBackgroundToken 会话态严格只读 chrome.storage.session，绝不回退本地残留 Token', async () => {
  const localStore = {
    ws_v13_token_session_only: true,
    ws_v10_gh_sync: { token: 'ghp_local_residual_1234567890' }
  };
  const sessionStore = {};
  const makeGet = store => async keys => {
    const list = Array.isArray(keys) ? keys : [keys];
    const out = {};
    for (const k of list) if (k in store) out[k] = store[k];
    return out;
  };
  globalThis.chrome = {
    storage: {
      local: { get: makeGet(localStore) },
      session: { get: makeGet(sessionStore) }
    }
  };
  // 会话态开启且 session 为空：即使 cfg 或 local 中残留旧 Token，也必须返回空字符串
  assert.equal(await resolveBackgroundToken({ token: 'ghp_local_residual_1234567890', tokenSessionOnly: true }), '');
  assert.equal(await resolveBackgroundToken({ token: 'ghp_local_residual_1234567890' }), '');
  // 会话态开启且 session 有值：只使用 session Token
  sessionStore.ws_v13_session_token = 'ghp_session_valid_1234567890';
  assert.equal(await resolveBackgroundToken({ token: 'ghp_local_residual_1234567890', tokenSessionOnly: true }), 'ghp_session_valid_1234567890');
  // 关闭会话态：读取本地持久化 Token，忽略 session 残留
  localStore.ws_v13_token_session_only = false;
  assert.equal(await resolveBackgroundToken({ token: 'ghp_local_valid_1234567890', tokenSessionOnly: false }), 'ghp_local_valid_1234567890');
  assert.equal(await resolveBackgroundToken({}), '');
  delete globalThis.chrome;
});
