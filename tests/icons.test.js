import test from 'node:test';
import assert from 'node:assert/strict';

// icons.js 依赖 state.js -> window
globalThis.window = { WS_DEFAULT_DATA: {}, addEventListener(){}, removeEventListener(){}, location: { search: '' } };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener(){} };
globalThis.localStorage = { getItem: () => null, setItem(){} };

const iconDb = await import('../js/app/icon-db.js');
const icons = await import('../js/app/icons.js');

const ICON_A = 'data:image/png;base64,' + 'A'.repeat(24);
const ICON_B = 'data:image/webp;base64,' + 'B'.repeat(24);

test('icon-db 在无 IndexedDB 环境下降级为内存 Map 并可读写', async () => {
  iconDb.__resetIconDbForTests();
  await iconDb.putIcon('custom:1', ICON_A, 'custom', 1000);
  await iconDb.bulkPutIcons([
    { key: 'custom:2', dataUrl: ICON_B, source: 'cache', updatedAt: 2000 },
    { key: '', dataUrl: ICON_B }
  ]);
  assert.equal((await iconDb.getIcon('custom:1')).dataUrl, ICON_A);
  assert.equal((await iconDb.getAllIcons()).length, 2);
  assert.equal((await iconDb.getAllIcons('custom')).length, 1);
  assert.equal((await iconDb.getAllIcons('cache')).length, 1);
  await iconDb.deleteIcon('custom:1');
  assert.equal(await iconDb.getIcon('custom:1'), null);
});

test('migrateLegacyIconsToDb 将内嵌 base64 customIcon 迁移为 iconKey', async () => {
  iconDb.__resetIconDbForTests();
  await icons.initIconCache();
  const bookmarks = [
    { id: 'b1', url: 'https://a.com/', customIcon: ICON_A },
    { id: 'b2', url: 'https://b.com/', customIcon: 'https://cdn.example.com/icon.png' },
    { id: 'b3', url: 'https://c.com/' }
  ];
  const migrated = await icons.migrateLegacyIconsToDb(bookmarks);
  assert.equal(migrated, 1);
  assert.equal(bookmarks[0].iconKey, 'custom:b1');
  assert.equal(bookmarks[0].customIcon, undefined);
  assert.ok(bookmarks[0].iconUpdatedAt > 0);
  assert.equal(bookmarks[1].customIcon, 'https://cdn.example.com/icon.png');
  assert.equal(bookmarks[1].iconKey, undefined);
  assert.equal(bookmarks[2].iconKey, undefined);

  assert.equal(icons.getIconDataByKey('custom:b1'), ICON_A);
  assert.equal(icons.getBookmarkIconData(bookmarks[0]), ICON_A);
  assert.equal(icons.getBookmarkIconData(bookmarks[1]), 'https://cdn.example.com/icon.png');

  // 再次迁移应为幂等
  assert.equal(await icons.migrateLegacyIconsToDb(bookmarks), 0);
});

test('setBookmarkCustomIconData / clearBookmarkCustomIconData 维护图标库与书签字段', async () => {
  iconDb.__resetIconDbForTests();
  await icons.initIconCache();
  const bm = { id: 'b9', url: 'https://x.com/' };
  await icons.setBookmarkCustomIconData(bm, ICON_B, 'custom');
  assert.equal(bm.iconKey, 'custom:b9');
  assert.equal(bm.customIcon, undefined);
  assert.equal((await iconDb.getIcon('custom:b9')).dataUrl, ICON_B);
  assert.equal(icons.getBookmarkIconData(bm), ICON_B);

  await icons.clearBookmarkCustomIconData(bm);
  assert.equal(bm.iconKey, undefined);
  assert.equal(bm.customIcon, undefined);
  assert.equal(await iconDb.getIcon('custom:b9'), null);
  assert.equal(icons.getBookmarkIconData(bm), '');
});

test('initIconCache 不再全量载入，按需 ensureIconLoaded 读取并写入缓存', async () => {
  iconDb.__resetIconDbForTests();
  await iconDb.putIcon('custom:z', ICON_A, 'custom', 123);
  await icons.initIconCache();
  assert.equal(icons.getIconCacheSize(), 0);
  assert.equal(icons.getIconDataByKey('custom:z'), '');
  const loaded = await icons.ensureIconLoaded('custom:z');
  assert.equal(loaded, ICON_A);
  assert.equal(icons.getIconDataByKey('custom:z'), ICON_A);
  assert.equal(icons.getIconCacheSize(), 1);
  // 并发请求合并
  const [a, b] = await Promise.all([icons.ensureIconLoaded('custom:z'), icons.ensureIconLoaded('custom:z')]);
  assert.equal(a, ICON_A);
  assert.equal(b, ICON_A);
});

test('图标内存缓存 LRU 上限 200 并淘汰最久未使用条目', async () => {
  await icons.initIconCache();
  assert.equal(icons.ICON_CACHE_LIMIT, 200);
  for (let i = 0; i < 205; i++) {
    icons.setIconCacheEntry(`k${i}`, `data:image/png;base64,${i}`);
  }
  assert.equal(icons.getIconCacheSize(), 200);
  assert.equal(icons.getIconDataByKey('k0'), '');
  assert.equal(icons.getIconDataByKey('k4'), '');
  assert.equal(icons.getIconDataByKey('k5'), 'data:image/png;base64,5');
  // 访问 k5 后它变为最近使用；写入新条目应淘汰 k6
  assert.equal(icons.getIconDataByKey('k5'), 'data:image/png;base64,5');
  icons.setIconCacheEntry('k205', 'data:image/png;base64,205');
  assert.equal(icons.getIconDataByKey('k5'), 'data:image/png;base64,5');
  assert.equal(icons.getIconDataByKey('k6'), '');
  assert.equal(icons.getIconCacheSize(), 200);
});

test('preloadFirstScreenIcons 只预热当前空间前 limit 个图标，不退化为全量载入', async () => {
  iconDb.__resetIconDbForTests();
  await icons.initIconCache();
  const { state } = await import('../js/app/state.js');
  state.currentSpace = 'ai';
  state.bookmarks = [];
  for (let i = 0; i < 25; i++) {
    const id = `pre${i}`;
    state.bookmarks.push({ id, space: 'ai', group: 'g', title: `T${i}`, url: `https://pre${i}.example/`, iconKey: `custom:${id}` });
    await iconDb.putIcon(`custom:${id}`, `data:image/png;base64,${i}`, 'custom', i);
  }
  const loaded = await icons.preloadFirstScreenIcons({ limit: 18, timeoutMs: 1000 });
  assert.equal(loaded, 18);
  assert.equal(icons.getIconCacheSize(), 18);
  assert.ok(icons.getIconDataByKey('custom:pre0'));
  assert.ok(icons.getIconDataByKey('custom:pre17'));
  assert.equal(icons.getIconDataByKey('custom:pre18'), '');
  assert.equal(icons.getIconDataByKey('custom:pre24'), '');
  // 非当前空间图标不被预热
  state.currentSpace = 'software';
  state.bookmarks.push({ id: 'sw1', space: 'software', group: 'g', title: 'S', url: 'https://sw.example/', iconKey: 'custom:sw1' });
  await iconDb.putIcon('custom:sw1', ICON_B, 'custom', 99);
  await icons.initIconCache();
  const loadedSw = await icons.preloadFirstScreenIcons({ limit: 18, timeoutMs: 1000 });
  assert.equal(loadedSw, 1);
  assert.equal(icons.getIconDataByKey('custom:sw1'), ICON_B);
  assert.equal(icons.getIconDataByKey('custom:pre0'), '');
});

test('lookupOfficialBrandSvg 使用 Map 精确/父域名 O(1) 匹配', () => {
  const exact = icons.lookupOfficialBrandSvg('github.com');
  assert.ok(exact.startsWith('data:image/svg+xml'), '精确域名应命中品牌 SVG');
  assert.ok(icons.lookupOfficialBrandSvg('gemini.google.com').startsWith('data:image/svg+xml'));
  assert.equal(icons.lookupOfficialBrandSvg('sub.gemini.google.com'), icons.lookupOfficialBrandSvg('gemini.google.com'), '子域名应逐级匹配父域名');
  assert.equal(icons.lookupOfficialBrandSvg('notgithub.com'), '');
  assert.equal(icons.lookupOfficialBrandSvg(''), '');
});

test('buildChromeFaviconUrl 扩展环境生成 /_favicon/，网页降级环境返回空串', () => {
  const prevChrome = globalThis.chrome;
  try {
    delete globalThis.chrome;
    assert.equal(icons.buildChromeFaviconUrl('https://example.com/a?b=1'), '');
    globalThis.chrome = { runtime: { getURL: p => `chrome-extension://test${p}` } };
    const url = icons.buildChromeFaviconUrl('https://example.com/a?b=1');
    assert.equal(url, 'chrome-extension://test/_favicon/?pageUrl=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&size=32');
    assert.ok(icons.buildChromeFaviconUrl('https://example.com/', 64).endsWith('&size=64'));
  } finally {
    if (prevChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = prevChrome;
  }
});

test('原生 /_favicon/ 排在第三方远程图标之前，内网主机绝不请求第三方', () => {
  const prevChrome = globalThis.chrome;
  try {
    globalThis.chrome = { runtime: { getURL: p => `chrome-extension://test${p}` } };
    const pub = icons.getHighDefIconInfo({ id: 'pub1', url: 'https://public-site.example/page', title: 'Public' });
    assert.ok(pub.primarySrc.startsWith('chrome-extension://test/_favicon/'), '公网站点应优先使用原生 favicon');
    assert.ok(pub.chain.indexOf(pub.primarySrc) < pub.chain.findIndex(u => u.includes('favicon.im')), '原生 favicon 应排在 favicon.im 之前');
    assert.ok(pub.chain.findIndex(u => u.includes('favicon.im')) < pub.chain.findIndex(u => u.includes('google.com')), 'favicon.im 应排在 google 之前');
    assert.ok(pub.chain.findIndex(u => u.includes('google.com')) < pub.chain.findIndex(u => u.includes('iowen.cn')), 'google 应排在 iowen 之前');

    for (const url of ['http://nas:8080/', 'http://gitlab/', 'https://app.internal/', 'https://box.local/']) {
      const priv = icons.getHighDefIconInfo({ id: 'priv', url, title: 'Private' });
      assert.ok(priv.primarySrc.startsWith('chrome-extension://test/_favicon/'), `${url} 可尝试本地原生 favicon`);
      assert.ok(priv.chain.every(u => !/favicon\.im|google\.com\/s2|iowen\.cn/.test(u)), `${url} 不得回退第三方公网图标服务`);
    }
  } finally {
    if (prevChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = prevChrome;
  }
});

test('远程图标负缓存：失败后直接走兜底，手动刷新前清除负缓存', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  const { state } = await import('../js/app/state.js');
  try {
    globalThis.chrome = { runtime: { getURL: p => `chrome-extension://test${p}` } };
    const host = 'neg-cache-test.example';
    icons.clearRemoteIconHostFailure(host);
    icons.markRemoteIconHostFailed(host);
    assert.equal(icons.isRemoteIconHostFailed(host), true);
    const info = icons.getHighDefIconInfo({ id: 'neg1', url: `https://${host}/a`, title: 'Neg' });
    assert.equal(info.primarySrc, '', '负缓存命中时直接走首字母兜底');
    assert.deepEqual(info.chain, []);
    const html = icons.renderCardIconInnerHtml({ id: 'neg1', url: `https://${host}/a`, title: 'Neg' });
    assert.ok(!html.includes('<img'), '负缓存命中不应渲染远程 img 请求');
    assert.ok(html.includes('N'), '应渲染首字母兜底');

    // 全部远程链探测失败后自动写入负缓存
    const exhaustHost = 'exhaust-test.example';
    icons.clearRemoteIconHostFailure(exhaustHost);
    const attrs = {
      'data-host': exhaustHost,
      'data-remote-icon': '1',
      'data-fallback-chain': JSON.stringify([
        'https://favicon.im/exhaust-test.example?larger=true',
        'https://www.google.com/s2/favicons?domain=exhaust-test.example&sz=128',
        'https://api.iowen.cn/favicon/exhaust-test.example.png'
      ]),
      'data-step': '0'
    };
    const img = {
      src: 'chrome-extension://test/_favicon/?pageUrl=x',
      style: {},
      nextElementSibling: { style: {} },
      getAttribute: k => (k in attrs ? attrs[k] : null),
      setAttribute: (k, v) => { attrs[k] = String(v); }
    };
    for (let i = 0; i < 4; i++) icons.handleIconError(img);
    assert.equal(icons.isRemoteIconHostFailed(exhaustHost), true, '全部远程图标失败应写入负缓存');
    assert.equal(img.style.display, 'none');
    assert.equal(img.nextElementSibling.style.display, 'flex');

    // 手动刷新前清除负缓存
    icons.clearRemoteIconHostFailure(host);
    assert.equal(icons.isRemoteIconHostFailed(host), false);
    state.bookmarks = [{ id: 'refresh1', url: `https://${host}/a`, title: 'Refresh', desc: '', group: 'g' }];
    let failedAtFetch = null;
    globalThis.fetch = async () => {
      failedAtFetch = icons.isRemoteIconHostFailed(host);
      throw new Error('mock network fail');
    };
    await icons.refreshBookmarkIcon('refresh1');
    assert.equal(failedAtFetch, false, '手动刷新开始前应清除该 host 的负缓存');
    assert.equal(icons.isRemoteIconHostFailed(host), true, '刷新再次全部失败后应重新写入负缓存');
  } finally {
    icons.clearRemoteIconHostFailure('neg-cache-test.example');
    icons.clearRemoteIconHostFailure('exhaust-test.example');
    if (prevChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});
