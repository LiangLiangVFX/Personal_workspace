import test from 'node:test';
import assert from 'node:assert/strict';
import { GIST_FILENAME, KEYS } from '../js/shared/constants.js';
import { clearDiagnostics, getDiagnostics } from '../js/shared/diagnostics.js';

const localStore = {};
const sessionStore = {};
const alarms = new Map();

function pick(store, keys) {
  const list = Array.isArray(keys) ? keys : (typeof keys === 'string' ? [keys] : Object.keys(keys || {}));
  const out = {};
  list.forEach(k => { if (k in store) out[k] = store[k]; });
  return out;
}

globalThis.chrome = {
  storage: {
    local: {
      async get(keys) { return pick(localStore, keys); },
      async set(obj) { Object.assign(localStore, obj); }
    },
    session: {
      async get(keys) { return pick(sessionStore, keys); },
      async set(obj) { Object.assign(sessionStore, obj); },
      async remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        list.forEach(k => { delete sessionStore[k]; });
      }
    }
  },
  alarms: {
    async create(name, info) { alarms.set(name, info); },
    async clear(name) { alarms.delete(name); }
  }
};

const { triggerBackgroundPush, SYNC_RETRY_ALARM } = await import('../js/background/sync.js');

function resetEnv() {
  [localStore, sessionStore].forEach(store => Object.keys(store).forEach(k => delete store[k]));
  alarms.clear();
  clearDiagnostics();
  localStore[KEYS.bookmarks] = [
    { id: 'b1', space: 'ai', group: 'g', title: 'Example', url: 'https://example.com/a', desc: '' }
  ];
  localStore[KEYS.updatedAt] = 1000;
  localStore[KEYS.ghSync] = {
    token: 'ghp_mocktoken1234567890abcdef',
    gistId: 'abcdef0123456789abcdef0123456789',
    autoSync: true,
    lastSyncAt: 500,
    lastRemoteUpdatedAt: 1000
  };
  localStore[KEYS.syncMeta] = { dirty: false, dirtyAt: 0, retryCount: 0, lastError: '' };
}

function makeResponse(status, body, headers = {}) {
  const nullBody = status === 304 || status === 204 || status === 205 || body == null;
  return new Response(nullBody ? null : (typeof body === 'string' ? body : JSON.stringify(body)), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  });
}

async function runPushWithConflictFetch(handler) {
  resetEnv();
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    calls.push({ url: String(url), method });
    return handler(String(url), method, opts);
  };
  const result = await triggerBackgroundPush(false);
  return { result, calls };
}

function assertNoPush(calls) {
  assert.equal(calls.filter(c => c.method === 'PATCH' || c.method === 'POST').length, 0, '冲突检测失败后严禁触发 PATCH/POST');
}

test('后台冲突检测遇到 500 时中止推送并进入 alarms 退避', async () => {
  const { result, calls } = await runPushWithConflictFetch(() => makeResponse(500, { message: 'server error' }));
  assert.equal(result.ok, false);
  assertNoPush(calls);
  const meta = localStore[KEYS.syncMeta];
  assert.equal(meta.retryCount, 1);
  assert.equal(meta.dirty, true);
  assert.match(meta.lastError, /HTTP 500/);
  assert.ok(alarms.has(SYNC_RETRY_ALARM), '5xx 应创建退避 alarm');
  assert.ok(getDiagnostics().some(l => l.category === 'sync' && /冲突检测失败/.test(l.message)), '应写入诊断日志');
});

test('后台冲突检测遇到网络异常时中止推送并进入退避', async () => {
  const { result, calls } = await runPushWithConflictFetch(() => { throw new TypeError('fetch failed'); });
  assert.equal(result.ok, false);
  assertNoPush(calls);
  const meta = localStore[KEYS.syncMeta];
  assert.equal(meta.retryCount, 1);
  assert.equal(meta.dirty, true);
  assert.ok(alarms.has(SYNC_RETRY_ALARM));
  assert.ok(getDiagnostics().some(l => l.category === 'sync' && /冲突检测失败/.test(l.message)));
});

test('后台冲突检测 raw_url 补拉失败时中止推送并进入退避', async () => {
  const rawUrl = 'https://gist.githubusercontent.com/mockuser/mockgist/raw/main.json';
  const { result, calls } = await runPushWithConflictFetch(url => {
    if (url.includes('gist.githubusercontent.com')) return makeResponse(500, 'raw error');
    return makeResponse(200, {
      files: {
        'personal_workspace_sync.json': {
          filename: 'personal_workspace_sync.json',
          content: '{"truncated":true',
          truncated: true,
          raw_url: rawUrl
        }
      }
    });
  });
  assert.equal(result.ok, false);
  assertNoPush(calls);
  assert.ok(calls.some(c => c.url.includes('gist.githubusercontent.com')), '应尝试补拉 raw_url');
  const meta = localStore[KEYS.syncMeta];
  assert.equal(meta.retryCount, 1);
  assert.ok(alarms.has(SYNC_RETRY_ALARM));
});

for (const status of [401, 403]) {
  test(`后台冲突检测遇到 ${status} 鉴权失败时中止推送且不进入退避`, async () => {
    const { result, calls } = await runPushWithConflictFetch(() => makeResponse(status, { message: 'forbidden' }));
    assert.equal(result.ok, false);
    assertNoPush(calls);
    const meta = localStore[KEYS.syncMeta];
    assert.equal(meta.retryCount, 0, '致命鉴权错误不应累计重试');
    assert.equal(meta.dirty, false);
    assert.match(meta.lastError, /鉴权失败|Token 无效/);
    assert.equal(alarms.has(SYNC_RETRY_ALARM), false, '401/403 不应创建退避 alarm');
  });
}

test('后台冲突检测 404 中止推送且不进入退避', async () => {
  const { result, calls } = await runPushWithConflictFetch(() => makeResponse(404, { message: 'Not Found' }));
  assert.equal(result.ok, false);
  assertNoPush(calls);
  const meta = localStore[KEYS.syncMeta];
  assert.equal(meta.retryCount, 0);
  assert.match(meta.lastError, /不存在|已删除/);
  assert.equal(alarms.has(SYNC_RETRY_ALARM), false);
});

test('后台冲突检测 429 优先遵循 Retry-After 并采用更长退避', async () => {
  const { result, calls } = await runPushWithConflictFetch(() => makeResponse(429, { message: 'rate limited' }, { 'retry-after': '120' }));
  assert.equal(result.ok, false);
  assertNoPush(calls);
  const meta = localStore[KEYS.syncMeta];
  assert.equal(meta.retryCount, 1);
  assert.match(meta.lastError, /速率限制/);
  const alarm = alarms.get(SYNC_RETRY_ALARM);
  assert.ok(alarm, '429 应创建退避 alarm');
  assert.equal(alarm.delayInMinutes, 2, '应遵循 Retry-After 120 秒 → 2 分钟');
});

function headerValue(headers, name) {
  if (!headers) return '';
  const target = name.toLowerCase();
  const key = Object.keys(headers).find(k => k.toLowerCase() === target);
  return key ? headers[key] : '';
}

test('后台冲突预检携带 If-None-Match 且 304 时放行 PATCH 并刷新锚点', async () => {
  resetEnv();
  localStore[KEYS.ghSync].lastRemoteEtag = '"etag-1"';
  localStore[KEYS.ghSync].lastRemoteRevision = 'rev-1';
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    calls.push({ url: String(url), method, headers: opts.headers || {} });
    if (method === 'GET') return makeResponse(304, '', { etag: '"etag-1"' });
    if (method === 'PATCH') return makeResponse(200, { id: 'abcdef0123456789abcdef0123456789', history: [{ version: 'rev-2' }] }, { etag: '"etag-2"' });
    return makeResponse(500, { message: 'unexpected' });
  };
  const result = await triggerBackgroundPush(false);
  assert.equal(result.ok, true);
  const getCall = calls.find(c => c.method === 'GET');
  assert.equal(headerValue(getCall.headers, 'If-None-Match'), '"etag-1"');
  assert.ok(calls.some(c => c.method === 'PATCH'), '304 应放行 PATCH');
  assert.equal(localStore[KEYS.ghSync].lastRemoteRevision, 'rev-2');
  assert.equal(localStore[KEYS.ghSync].lastRemoteEtag, '"etag-2"');
});

test('后台冲突预检无 lastRemoteEtag 时不携带 If-None-Match', async () => {
  resetEnv();
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    calls.push({ method, headers: opts.headers || {} });
    if (method === 'GET') {
      return makeResponse(200, {
        history: [{ version: 'rev-1' }],
        files: { [GIST_FILENAME]: { filename: GIST_FILENAME, content: JSON.stringify({ updatedAt: 1000, bookmarks: [] }), truncated: false } }
      }, { etag: '"etag-1"' });
    }
    return makeResponse(200, { id: 'abcdef0123456789abcdef0123456789', history: [{ version: 'rev-2' }] }, { etag: '"etag-2"' });
  };
  const result = await triggerBackgroundPush(false);
  assert.equal(result.ok, true);
  assert.equal(headerValue(calls.find(c => c.method === 'GET').headers, 'If-None-Match'), '');
});

test('服务端 revision 变化时即使本地时钟倒退/远端 updatedAt 更旧也判定冲突并严禁 PATCH', async () => {
  resetEnv();
  localStore[KEYS.ghSync].lastRemoteRevision = 'rev-old';
  localStore[KEYS.ghSync].lastRemoteUpdatedAt = 9_999_999_999_999;
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    calls.push({ method });
    if (method === 'GET') {
      return makeResponse(200, {
        history: [{ version: 'rev-new' }],
        files: {
          [GIST_FILENAME]: {
            filename: GIST_FILENAME,
            content: JSON.stringify({ updatedAt: 1000, bookmarks: [{ id: 'remote', url: 'https://remote.example/' }] }),
            truncated: false
          }
        }
      }, { etag: '"etag-new"' });
    }
    return makeResponse(200, {});
  };
  const result = await triggerBackgroundPush(false);
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assertNoPush(calls);
  assert.equal(localStore[KEYS.syncConflict].remoteUpdatedAt, 1000);
});

test('服务端 revision 未变化时即使远端 updatedAt 更新也不误报冲突并放行 PATCH', async () => {
  resetEnv();
  localStore[KEYS.ghSync].lastRemoteRevision = 'rev-same';
  localStore[KEYS.ghSync].lastRemoteUpdatedAt = 1000;
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    calls.push({ method });
    if (method === 'GET') {
      return makeResponse(200, {
        history: [{ version: 'rev-same' }],
        files: {
          [GIST_FILENAME]: {
            filename: GIST_FILENAME,
            content: JSON.stringify({ updatedAt: 9_999_999_999_999, bookmarks: [{ id: 'remote', url: 'https://remote.example/' }] }),
            truncated: false
          }
        }
      }, { etag: '"etag-same"' });
    }
    return makeResponse(200, { id: 'abcdef0123456789abcdef0123456789', history: [{ version: 'rev-next' }] }, { etag: '"etag-next"' });
  };
  const result = await triggerBackgroundPush(false);
  assert.equal(result.ok, true);
  assert.ok(calls.some(c => c.method === 'PATCH'));
  assert.equal(localStore[KEYS.ghSync].lastRemoteRevision, 'rev-next');
});

test('推送成功响应缺少 ETag 时清空 lastRemoteEtag 避免残留旧锚点', async () => {
  resetEnv();
  localStore[KEYS.ghSync].lastRemoteEtag = '"stale-etag"';
  localStore[KEYS.ghSync].lastRemoteRevision = 'rev-1';
  globalThis.fetch = async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    if (method === 'GET') return makeResponse(304, '');
    if (method === 'PATCH') return makeResponse(200, { id: 'abcdef0123456789abcdef0123456789', history: [{ version: 'rev-2' }] });
    return makeResponse(500, {});
  };
  const result = await triggerBackgroundPush(false);
  assert.equal(result.ok, true);
  assert.equal(localStore[KEYS.ghSync].lastRemoteRevision, 'rev-2');
  assert.equal(localStore[KEYS.ghSync].lastRemoteEtag, '');
});
