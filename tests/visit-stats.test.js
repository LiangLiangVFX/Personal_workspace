import test from 'node:test';
import assert from 'node:assert/strict';

// telemetry.js -> state.js 在模块求值时读取 window
globalThis.window = { WS_DEFAULT_DATA: {}, open(){}, addEventListener(){}, removeEventListener(){} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener(){} };
const written = {};
globalThis.localStorage = {
  getItem: k => (k in written ? written[k] : null),
  setItem: (k, v) => { written[k] = v; }
};

const { state } = await import('../js/app/state.js');
const storage = await import('../js/app/storage.js');
const telemetry = await import('../js/app/telemetry.js');
const { KEYS } = await import('../js/shared/constants.js');
const { searchBookmarksWeighted } = await import('../js/app/search.js');

test('点击书签仅更新独立访问遥测，不修改 bookmarks 且不触发云同步', async () => {
  for (const k of Object.keys(written)) delete written[k];
  state.bookmarks = [{ id: 'b1', url: 'https://example.com/page?utm_source=x', title: 'Example', desc: '', group: 'g', updatedAt: 100 }];
  state.recentVisits = [];
  state.visitStats = {};
  let syncCalls = 0;
  storage.setSyncScheduler(() => { syncCalls++; });

  const before = JSON.stringify(state.bookmarks);
  telemetry.recordBookmarkVisit('b1', state.bookmarks[0].url);
  telemetry.recordBookmarkVisit('b1', state.bookmarks[0].url);
  await storage.flushStorageWrites();

  assert.equal(JSON.stringify(state.bookmarks), before, 'bookmarks 对象不得被访问统计改写');
  assert.equal(state.bookmarks[0].visits, undefined);
  assert.equal(state.bookmarks[0].lastVisited, undefined);
  assert.equal(state.recentVisits.length, 1);
  assert.equal(state.recentVisits[0].count, undefined, 'recentVisits 只记录访问顺序，不再保存次数');
  const statKey = telemetry.getVisitStatKey(state.bookmarks[0].url);
  assert.equal(statKey, 'example.com/page');
  assert.equal(state.visitStats[statKey].count, 2);
  assert.equal(telemetry.getVisitCountForUrl(state.bookmarks[0].url), 2);
  assert.ok(state.visitStats[statKey].lastVisited > 0);
  assert.ok(written[KEYS.visitStats], '应写入独立访问统计键');
  assert.ok(written[KEYS.recentVisits], '应写入最近足迹键');
  assert.equal(written[KEYS.updatedAt], undefined, '不得写入同步时间戳');
  assert.equal(syncCalls, 0, '不得触发防抖云同步');
});

test('openBookmarkUrl 打开书签不触发同步调度，并兼容 URL 键统计', async () => {
  state.bookmarks = [{ id: 'b2', url: 'https://www.example.org/a/', title: 'Org', desc: '', group: 'g' }];
  state.recentVisits = [];
  state.visitStats = {};
  let syncCalls = 0;
  let opened = '';
  storage.setSyncScheduler(() => { syncCalls++; });
  globalThis.window.open = url => { opened = url; return null; };

  telemetry.openBookmarkUrl('b2', state.bookmarks[0].url, false);
  await storage.flushStorageWrites();
  assert.equal(opened, 'https://www.example.org/a/');
  assert.equal(syncCalls, 0);
  assert.equal(state.visitStats['example.org/a'].count, 1);
  assert.equal(state.bookmarks[0].visits, undefined);
});

test('searchBookmarksWeighted 读取独立访问统计并兼容旧 bm.visits 字段', () => {
  state.recentVisits = [];
  state.visitStats = {
    'a.com': { id: 'b1', url: 'https://a.com/', count: 10, lastVisited: 1 }
  };
  state.bookmarks = [
    { id: 'b1', url: 'https://a.com/', title: 'Same Title', desc: '', group: 'g' },
    { id: 'b2', url: 'https://b.com/', title: 'Same Title', desc: '', group: 'g', visits: 8 },
    { id: 'b3', url: 'https://c.com/', title: 'Same Title', desc: '', group: 'g' }
  ];
  const res = searchBookmarksWeighted('same');
  assert.equal(res[0].id, 'b1', '独立访问统计应提升排序权重');
  assert.equal(res[1].id, 'b2', '旧 visits 字段应兼容参与加权');
  assert.equal(res[2].id, 'b3');
});
