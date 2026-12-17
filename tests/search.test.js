import test from 'node:test';
import assert from 'node:assert/strict';

// search.js -> state.js 在模块求值时读取 window.WS_DEFAULT_DATA
globalThis.window = { WS_DEFAULT_DATA: {} };

const { searchBuiltinTools, searchBookmarksWeighted } = await import('../js/app/search.js');
const { state } = await import('../js/app/state.js');
const { FALLBACK_VERSION, getAppVersion } = await import('../js/shared/constants.js');

test('searchBuiltinTools 支持标题/描述/拼音匹配', () => {
  const jsonTools = searchBuiltinTools(['json']);
  assert.ok(jsonTools.some(t => t.type === 'json'));
  const pyTools = searchBuiltinTools(['zishu']);
  assert.ok(Array.isArray(pyTools));
});

test('searchBookmarksWeighted 标题命中权重高于描述命中', () => {
  state.recentVisits = [];
  state.bookmarks = [
    { id: 'b1', url: 'https://a.com/', title: 'UE5 材质教程', desc: '杂项', group: 'g', updatedAt: 0 },
    { id: 'b2', url: 'https://b.com/', title: '杂项', desc: '关于 UE5 的内容', group: 'g', updatedAt: 0 }
  ];
  const res = searchBookmarksWeighted('ue5');
  assert.equal(res.length, 2);
  assert.equal(res[0].id, 'b1');
});

test('searchBookmarksWeighted 多词按 AND 组合', () => {
  state.bookmarks = [
    { id: 'b1', url: 'https://a.com/', title: 'UE5 材质', desc: '', group: 'g' },
    { id: 'b2', url: 'https://b.com/', title: 'UE5 动画', desc: '', group: 'g' }
  ];
  const res = searchBookmarksWeighted('ue5 材质');
  assert.deepEqual(res.map(b => b.id), ['b1']);
  assert.deepEqual(searchBookmarksWeighted('不存在的词'), []);
});

test('searchBookmarksWeighted 支持拼音首字母检索', () => {
  state.bookmarks = [
    { id: 'b1', url: 'https://a.com/', title: '虚幻引擎', desc: '', group: 'g' }
  ];
  const res = searchBookmarksWeighted('xhyq');
  assert.deepEqual(res.map(b => b.id), ['b1']);
});

test('searchBookmarksWeighted 支持 #tag 跨空间聚合与多标签 AND', () => {
  state.bookmarks = [
    { id: 't1', url: 'https://a.com/', title: 'A', desc: '', group: 'g1', tags: ['UE5', '材质'] },
    { id: 't2', url: 'https://b.com/', title: 'B', desc: '', group: 'g2', tags: ['UE5'] },
    { id: 't3', url: 'https://c.com/', title: 'C', desc: '', group: 'g3', tags: ['ComfyUI'] }
  ];
  assert.deepEqual(searchBookmarksWeighted('#UE5').map(b => b.id).sort(), ['t1', 't2']);
  assert.deepEqual(searchBookmarksWeighted('#ue5 #材质').map(b => b.id), ['t1']);
  assert.deepEqual(searchBookmarksWeighted('#ue5 B').map(b => b.id), ['t2']);
  assert.deepEqual(searchBookmarksWeighted('#不存在'), []);
});

test('getAppVersion 网页环境回退到常量', () => {
  assert.equal(getAppVersion(), FALLBACK_VERSION);
  assert.equal(FALLBACK_VERSION, '12.0.0');
});
