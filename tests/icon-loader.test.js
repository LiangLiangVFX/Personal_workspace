import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { WS_DEFAULT_DATA: {}, DEFAULT_BOOKMARKS: undefined, addEventListener(){}, removeEventListener(){}, location: { search: '' } };
const scripts = [];
globalThis.document = {
  createElement: tag => {
    const el = { tag, src: '', async: false, onload: null, onerror: null };
    scripts.push(el);
    return el;
  },
  head: { appendChild() {} },
  getElementById: () => null,
  querySelectorAll: () => [],
  addEventListener(){}
};
globalThis.localStorage = { getItem: () => null, setItem(){} };

const { loadOfflineIconDictionary } = await import('../js/app/icons.js');

test('loadOfflineIconDictionary 并发调用只注入一次脚本，失败后允许重试', async () => {
  const p1 = loadOfflineIconDictionary();
  const p2 = loadOfflineIconDictionary();
  assert.equal(p1, p2);
  assert.equal(scripts.filter(s => s.tag === 'script').length, 1);
  assert.equal(scripts[0].src, 'js/bookmarks-data.js');

  // 模拟加载失败：promise 归零以便后续重试
  scripts[0].onerror();
  assert.equal(await p1, false);

  const p3 = loadOfflineIconDictionary();
  assert.notEqual(p3, p1);
  assert.equal(scripts.filter(s => s.tag === 'script').length, 2);
  scripts[1].onload();
  assert.equal(await p3, true);
});
