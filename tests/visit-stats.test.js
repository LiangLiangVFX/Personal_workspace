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

test('最近访问超过 40 条后再次点击，展示次数与 visitStats 保持一致', async () => {
  state.bookmarks = [];
  state.recentVisits = [];
  state.visitStats = {};
  for (let i = 0; i < 45; i++) {
    state.bookmarks.push({ id: `v${i}`, url: `https://site${i}.example/page`, title: `Site ${i}`, desc: '', group: 'g' });
  }
  state.bookmarks.forEach(b => telemetry.recordBookmarkVisit(b.id, b.url));
  await storage.flushStorageWrites();
  assert.equal(state.recentVisits.length, 40);
  const oldest = state.bookmarks[0];
  assert.equal(state.recentVisits.some(r => r.id === oldest.id), false, '最早记录应被挤出最近 40 条');

  telemetry.recordBookmarkVisit(oldest.id, oldest.url);
  await storage.flushStorageWrites();
  const statKey = telemetry.getVisitStatKey(oldest.url);
  assert.equal(state.visitStats[statKey].count, 2, '被挤出后再次访问应继续累计而非归 1');
  assert.equal(telemetry.getVisitCountForUrl(oldest.url), 2);
  assert.equal(state.recentVisits[0].id, oldest.id);

  const fakeList = { innerHTML: '' };
  const origGet = globalThis.document.getElementById;
  globalThis.document.getElementById = id => (id === 'recentVisitsList' ? fakeList : null);
  try {
    telemetry.renderRecentVisitsList();
  } finally {
    globalThis.document.getElementById = origGet;
  }
  assert.match(fakeList.innerHTML, /2 次/, '浮层展示次数应读取 visitStats 唯一真源');
});

test('删除单条最近访问与清空最近访问仅移除历史，不删除 visitStats', async () => {
  state.bookmarks = [
    { id: 'r1', url: 'https://keep.example/a', title: 'Keep', desc: '', group: 'g' },
    { id: 'r2', url: 'https://two.example/b', title: 'Two', desc: '', group: 'g' }
  ];
  state.recentVisits = [];
  state.visitStats = {};
  telemetry.recordBookmarkVisit('r1', state.bookmarks[0].url);
  telemetry.recordBookmarkVisit('r2', state.bookmarks[1].url);
  await storage.flushStorageWrites();
  const key1 = telemetry.getVisitStatKey(state.bookmarks[0].url);
  const key2 = telemetry.getVisitStatKey(state.bookmarks[1].url);

  assert.equal(telemetry.removeRecentVisit('r1'), true);
  await storage.flushStorageWrites();
  assert.equal(state.recentVisits.some(r => r.id === 'r1'), false);
  assert.equal(state.visitStats[key1].count, 1, '删除最近访问记录不得删除累计统计');

  telemetry.clearVisitTelemetry();
  await storage.flushStorageWrites();
  assert.equal(state.recentVisits.length, 0);
  assert.equal(state.visitStats[key1].count, 1, '清空最近访问不得删除累计统计');
  assert.equal(state.visitStats[key2].count, 1);
});

test('清理重复书签仅清理剩余书签中不存在的孤儿 visitStats', async () => {
  state.bookmarks = [
    { id: 'd1', url: 'https://dup.example/page?utm_source=keep', title: 'Keep', desc: '', group: 'g' },
    { id: 'o1', url: 'https://alive.example/', title: 'Alive', desc: '', group: 'g' }
  ];
  state.visitStats = {
    'dup.example/page': { id: 'd1', url: 'https://dup.example/page', count: 5, lastVisited: 10 },
    'alive.example': { id: 'o1', url: 'https://alive.example/', count: 2, lastVisited: 20 },
    'orphan.example/gone': { id: 'x', url: 'https://orphan.example/gone', count: 9, lastVisited: 30 }
  };
  const removed = telemetry.pruneOrphanVisitStats(state.bookmarks);
  await storage.flushStorageWrites();
  assert.deepEqual(removed, ['orphan.example/gone']);
  assert.equal(state.visitStats['dup.example/page'].count, 5, '保留书签的统计必须完好保留');
  assert.equal(state.visitStats['alive.example'].count, 2);
  assert.equal('orphan.example/gone' in state.visitStats, false);
});
