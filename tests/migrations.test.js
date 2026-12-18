import test from 'node:test';
import assert from 'node:assert/strict';
import { runMigrations, inferBaselineSchemaVersion } from '../js/shared/migrations.js';

function makeMemoryStore(initial = {}) {
  let data = { ...initial };
  return {
    get: () => ({ ...data }),
    snapshot: async () => JSON.parse(JSON.stringify(data)),
    restore: async snap => { data = JSON.parse(JSON.stringify(snap || {})); },
    persistVersion: async v => { data.version = v; },
    set: (k, v) => { data[k] = v; },
    getData: () => data
  };
}

test('runMigrations 按 version 升序执行且跳过已应用版本', async () => {
  const store = makeMemoryStore({ version: 1, a: 1 });
  const order = [];
  const events = [];
  const steps = [
    { version: 3, id: 'three', up: async () => { order.push(3); store.set('c', 3); } },
    { version: 1, id: 'one', up: async () => { order.push(1); } },
    { version: 2, id: 'two', up: async () => { order.push(2); store.set('b', 2); } }
  ];
  const res = await runMigrations({
    steps,
    currentVersion: 1,
    snapshot: store.snapshot,
    restore: store.restore,
    persistVersion: store.persistVersion,
    onEvent: e => events.push(e)
  });
  assert.deepEqual(order, [2, 3]);
  assert.equal(res.version, 3);
  assert.deepEqual(res.applied, ['two', 'three']);
  assert.equal(res.failed, null);
  assert.equal(store.getData().version, 3);
  assert.equal(store.getData().b, 2);
  assert.equal(events.filter(e => e.type === 'migration').length, 2);
});

test('runMigrations 在步骤失败时回滚数据与版本号并停止后续步骤', async () => {
  const store = makeMemoryStore({ version: 0, items: ['orig'] });
  let step3Ran = false;
  const steps = [
    { version: 1, id: 'ok-step', up: async () => { store.set('items', ['changed']); store.set('extra', true); } },
    { version: 2, id: 'bad-step', up: async () => { store.set('items', ['broken']); throw new Error('boom'); } },
    { version: 3, id: 'after-step', up: async () => { step3Ran = true; } }
  ];
  const events = [];
  const res = await runMigrations({
    steps,
    currentVersion: 0,
    snapshot: store.snapshot,
    restore: store.restore,
    persistVersion: store.persistVersion,
    onEvent: e => events.push(e)
  });
  assert.equal(res.version, 1);
  assert.deepEqual(res.applied, ['ok-step']);
  assert.equal(res.failed.id, 'bad-step');
  assert.equal(res.failed.version, 2);
  assert.equal(res.rolledBack, true);
  assert.equal(step3Ran, false);
  // 回滚到失败步骤执行前的快照：v1 的修改保留，v2 的部分修改被撤销
  assert.deepEqual(store.getData().items, ['changed']);
  assert.equal(store.getData().version, 1);
  assert.equal(store.getData().extra, true);
  assert.ok(events.some(e => e.type === 'migration-error' && e.meta.rolledBack === true));
});

test('runMigrations 全部已是最新版本时不执行任何步骤', async () => {
  let called = 0;
  const res = await runMigrations({
    steps: [{ version: 1, id: 'one', up: async () => { called++; } }],
    currentVersion: 3,
    snapshot: async () => ({}),
    restore: async () => {},
    persistVersion: async () => {}
  });
  assert.equal(called, 0);
  assert.equal(res.version, 3);
  assert.deepEqual(res.applied, []);
});

test('inferBaselineSchemaVersion 兼容旧版 iconMigrated 标志位', () => {
  assert.equal(inferBaselineSchemaVersion({}), 0);
  assert.equal(inferBaselineSchemaVersion({ ws_schema_version: 2 }), 2);
  assert.equal(inferBaselineSchemaVersion({ ws_v11_icon_migrated: true }), 1);
  assert.equal(inferBaselineSchemaVersion({ ws_schema_version: 3, ws_v11_icon_migrated: true }), 3);
  assert.equal(inferBaselineSchemaVersion({ ws_schema_version: 'bad' }), 0);
});
