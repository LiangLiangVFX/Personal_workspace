import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { WS_DEFAULT_DATA: {}, addEventListener(){}, removeEventListener(){}, location: { search: '' } };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener(){} };
globalThis.localStorage = { getItem: () => null, setItem(){} };

const { buildPaletteResults } = await import('../js/app/command-palette.js');
const { state } = await import('../js/app/state.js');

test('命令面板：普通关键词同时匹配书签与工具', () => {
  state.bookmarks = [{ id: 'b1', url: 'https://a.com/', title: 'UE5 材质教程', desc: '', group: 'g' }];
  state.recentVisits = [];
  state.currentEngine = 'local';
  const res = buildPaletteResults('ue5', { currentEngine: 'local' });
  assert.ok(res.items.some(it => it.type === 'bookmark' && it.id === 'b1'));
  assert.equal(res.fallback, null);

  const toolRes = buildPaletteResults('json', { currentEngine: 'local' });
  assert.ok(toolRes.items.some(it => it.type === 'tool' && it.id === 'json'));
});

test('命令面板：> 前缀触发快捷指令', () => {
  const res = buildPaletteResults('> 同步', { currentEngine: 'local' });
  assert.ok(res.items.every(it => it.type === 'command'));
  const ids = res.items.map(it => it.id);
  assert.ok(ids.includes('sync-push'));
  assert.ok(ids.includes('sync-pull'));

  const themeRes = buildPaletteResults('> 暗色', { currentEngine: 'local' });
  assert.deepEqual(themeRes.items.map(it => it.id), ['theme']);

  const empty = buildPaletteResults('', { currentEngine: 'local' });
  assert.ok(empty.items.length > 0);
  assert.ok(empty.items.every(it => it.type === 'command'));
});

test('命令面板：无结果时回退到外部引擎搜索', () => {
  state.bookmarks = [];
  const res = buildPaletteResults('zzzz-no-match-xyz', { currentEngine: 'local' });
  assert.equal(res.items.length, 0);
  assert.equal(res.fallback.engine, 'google');
  assert.equal(res.fallback.query, 'zzzz-no-match-xyz');
  assert.ok(res.fallback.url.startsWith('https://www.google.com/search?q='));

  const bing = buildPaletteResults('zzzz-no-match-xyz', { currentEngine: 'bing' });
  assert.equal(bing.fallback.engine, 'bing');
  assert.ok(bing.fallback.url.includes('bing.com'));
});
