import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS } from '../js/shared/constants.js';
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
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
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
