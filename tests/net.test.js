import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildGhHeaders,
  buildGistFilesPayload,
  extractGistRevision,
  getResponseEtag,
  isRemoteGistChanged,
  mergeBookmarksWithTombstones,
  mergeTombstones,
  mergeTodos,
  normalizeTombstoneKey,
  pruneTombstones,
  pruneTodos,
  parseGistFilesPayload,
  resolveGistFileContent,
  isAllowedGistRawUrl,
  TODO_TOMBSTONE_MAX_AGE_MS
} from '../js/shared/net.js';
import { getDiagnostics, clearDiagnostics } from '../js/shared/diagnostics.js';

test('buildGistFilesPayload 始终输出主数据与图标两个文件', () => {
  const files = buildGistFilesPayload({
    rawBms: [],
    spaceGroups: {},
    todos: [],
    memo: '',
    tombstones: {},
    nowTs: 1000,
    settings: { theme: 'dark', customLogo: '' }
  });
  assert.deepEqual(Object.keys(files).sort(), ['personal_workspace_icons.json', 'personal_workspace_sync.json']);
  const icons = JSON.parse(files['personal_workspace_icons.json'].content);
  assert.equal(icons.customLogo, '');
  assert.deepEqual(icons.icons, {});
  const main = JSON.parse(files['personal_workspace_sync.json'].content);
  assert.equal(main.settings.customLogo, '');
});

test('buildGistFilesPayload 将 base64 图标与自定义 Logo 拆分到图标文件', () => {
  const icon = 'data:image/webp;base64,' + 'A'.repeat(40);
  const files = buildGistFilesPayload({
    rawBms: [
      { id: 'b1', space: 'ai', group: 'g', title: 'T', url: 'https://example.com/a', desc: '', customIcon: icon },
      { id: 'b2', space: 'ai', group: 'g', title: 'T2', url: 'https://example.com/b', desc: '', customIcon: 'https://cdn.example.com/x.png' }
    ],
    spaceGroups: {},
    todos: [],
    memo: '',
    tombstones: {},
    nowTs: 2000,
    settings: { customLogo: 'data:image/png;base64,' + 'B'.repeat(20) }
  });
  const main = JSON.parse(files['personal_workspace_sync.json'].content);
  const icons = JSON.parse(files['personal_workspace_icons.json'].content);
  assert.equal(main.bookmarks[0].customIcon, undefined);
  assert.equal(main.bookmarks[1].customIcon, 'https://cdn.example.com/x.png');
  assert.equal(icons.icons['example.com/a'], icon);
  assert.ok(icons.customLogo.startsWith('data:image/png;base64,'));
});

test('buildGistFilesPayload 支持 iconKey 从 IndexedDB 图标库取数并保留 tags', () => {
  const icon = 'data:image/webp;base64,' + 'C'.repeat(40);
  const files = buildGistFilesPayload({
    rawBms: [
      { id: 'b1', space: 'ai', group: 'g', title: 'T', url: 'https://example.com/a', desc: '', iconKey: 'custom:b1', tags: ['UE5', '材质'] }
    ],
    spaceGroups: {},
    todos: [],
    memo: '',
    tombstones: {},
    nowTs: 3000,
    iconDataByKey: { 'custom:b1': icon },
    settings: { customLogo: '' }
  });
  const main = JSON.parse(files['personal_workspace_sync.json'].content);
  const icons = JSON.parse(files['personal_workspace_icons.json'].content);
  assert.equal(main.bookmarks[0].customIcon, undefined);
  assert.deepEqual(main.bookmarks[0].tags, ['UE5', '材质']);
  assert.equal(icons.icons['example.com/a'], icon);
});

test('hashString 稳定且对内容变化敏感', async () => {
  const { hashString } = await import('../js/shared/net.js');
  assert.equal(hashString('abc'), hashString('abc'));
  assert.notEqual(hashString('abc'), hashString('abd'));
  assert.match(hashString(''), /^[0-9a-f]{8}$/);
});

test('parseGistFilesPayload 从图标文件回填自定义图标与 Logo', async () => {
  const icon = 'data:image/webp;base64,' + 'A'.repeat(40);
  const gistJson = {
    files: {
      'personal_workspace_sync.json': {
        filename: 'personal_workspace_sync.json',
        content: JSON.stringify({
          updatedAt: 123,
          bookmarks: [{ id: 'b1', space: 'ai', group: 'g', title: 'T', url: 'https://example.com/a', desc: '' }],
          settings: { theme: 'dark', customLogo: '' },
          tombstones: {}
        })
      },
      'personal_workspace_icons.json': {
        filename: 'personal_workspace_icons.json',
        content: JSON.stringify({ customLogo: 'data:image/png;base64,AAAA', icons: { 'example.com/a': icon } })
      }
    }
  };
  const parsed = await parseGistFilesPayload(gistJson);
  assert.equal(parsed.bookmarks[0].customIcon, icon);
  assert.equal(parsed.settings.customLogo, 'data:image/png;base64,AAAA');
});

test('mergeBookmarksWithTombstones 按 updatedAt 取新并保留置顶/图标', () => {
  const now = 10_000_000;
  const local = [{ id: 'a', url: 'https://a.com/', title: '本地A', pinned: false, updatedAt: 100 }];
  const remote = [{ id: 'a', url: 'https://a.com/', title: '云端A', pinned: true, customIcon: 'data:image/png;base64,AAA', updatedAt: 200 }];
  const res = mergeBookmarksWithTombstones(local, remote, {}, {}, now);
  assert.equal(res.bookmarks.length, 1);
  assert.equal(res.bookmarks[0].title, '云端A');
  assert.equal(res.bookmarks[0].pinned, true);

  const localNewer = [{ id: 'a', url: 'https://a.com/', title: '本地新', updatedAt: 300 }];
  const res2 = mergeBookmarksWithTombstones(localNewer, remote, {}, {}, now);
  assert.equal(res2.bookmarks[0].title, '本地新');
  assert.equal(res2.bookmarks[0].pinned, true);
  assert.equal(res2.bookmarks[0].customIcon, 'data:image/png;base64,AAA');
});

test('mergeBookmarksWithTombstones 墓碑删除旧记录、阻止远端复活，且不误删更新记录', () => {
  const now = 10_000_000;
  const tomb = { 'a.com': now - 5000 };
  const oldLocal = [{ id: 'a', url: 'https://a.com/', title: 'A', updatedAt: now - 9000 }];
  const newerLocal = [{ id: 'a', url: 'https://a.com/', title: 'A', updatedAt: now - 1000 }];

  const r1 = mergeBookmarksWithTombstones(oldLocal, [], tomb, tomb, now);
  assert.equal(r1.bookmarks.length, 0);
  assert.equal(r1.removedByRemote, 1);

  const r2 = mergeBookmarksWithTombstones(newerLocal, [], tomb, tomb, now);
  assert.equal(r2.bookmarks.length, 1);

  const r3 = mergeBookmarksWithTombstones([], [{ id: 'a', url: 'https://a.com/', title: 'A', updatedAt: now - 9000 }], tomb, {}, now);
  assert.equal(r3.bookmarks.length, 0);
  assert.equal(r3.skippedByLocalTomb, 1);
});

test('mergeBookmarksWithTombstones 合并双方独有书签并去重', () => {
  const now = 10_000_000;
  const local = [
    { id: 'a', url: 'https://a.com/', title: 'A', updatedAt: 100 },
    { id: 'dup', url: 'https://a.com', title: 'A-dup', updatedAt: 100 }
  ];
  const remote = [{ id: 'b', url: 'https://www.b.com/x/', title: 'B', updatedAt: 100 }];
  const res = mergeBookmarksWithTombstones(local, remote, {}, {}, now);
  assert.deepEqual(res.bookmarks.map(b => b.id).sort(), ['a', 'b']);
  assert.equal(res.addedFromRemote, 1);
});

test('mergeBookmarksWithTombstones 随 updatedAt 合并 tags，远端清空标签可生效', () => {
  const now = 10_000_000;
  const local = [{ id: 'a', url: 'https://a.com/', title: 'A', tags: ['旧标签'], updatedAt: 100 }];
  const remoteNewer = [{ id: 'a', url: 'https://a.com/', title: 'A', tags: ['UE5', '材质'], updatedAt: 200 }];
  assert.deepEqual(mergeBookmarksWithTombstones(local, remoteNewer, {}, {}, now).bookmarks[0].tags, ['UE5', '材质']);

  const remoteCleared = [{ id: 'a', url: 'https://a.com/', title: 'A', updatedAt: 300 }];
  assert.deepEqual(mergeBookmarksWithTombstones(local, remoteCleared, {}, {}, now).bookmarks[0].tags, []);

  // 本地较新且无标签时，可继承远端标签
  const localNewerNoTags = [{ id: 'a', url: 'https://a.com/', title: 'A', updatedAt: 400 }];
  assert.deepEqual(mergeBookmarksWithTombstones(localNewerNoTags, remoteNewer, {}, {}, now).bookmarks[0].tags, ['UE5', '材质']);
});

test('pruneTombstones 清理过期并限制数量', () => {
  const now = 1_000_000_000_000;
  const old = now - 91 * 24 * 60 * 60 * 1000;
  const pruned = pruneTombstones({ 'old.com': old, 'new.com': now - 1000 }, now);
  assert.deepEqual(Object.keys(pruned), ['new.com']);

  const many = {};
  for (let i = 0; i < 600; i++) many[`s${i}.com`] = now - i;
  const limited = pruneTombstones(many, now);
  assert.equal(Object.keys(limited).length, 500);
  assert.ok('s0.com' in limited);
});

test('normalizeTombstoneKey 将旧版无协议墓碑 Key 对齐到新 canonicalUrlKey 规则', () => {
  assert.equal(normalizeTombstoneKey('example.com/page?utm_source=x'), 'example.com/page');
  assert.equal(normalizeTombstoneKey('https://www.Example.com/Page/?fbclid=1'), 'example.com/page');
  assert.equal(normalizeTombstoneKey(''), '');
});

test('mergeTombstones 归一化双方旧 Key 并对同 Key 取最大时间戳', () => {
  const now = 10_000_000;
  const localOld = { 'example.com/page?utm_source=old': now - 5000 };
  const remoteNew = { 'example.com/page': now - 1000 };
  const merged = mergeTombstones(localOld, remoteNew, now);
  assert.deepEqual(merged, { 'example.com/page': now - 1000 });
  // 旧墓碑规范化后同样能阻止旧书签复活
  const res = mergeBookmarksWithTombstones(
    [{ id: 'a', url: 'https://example.com/page', title: 'A', updatedAt: now - 9000 }],
    [],
    {},
    localOld,
    now
  );
  assert.equal(res.bookmarks.length, 0);
});

test('mergeTodos 按 updatedAt 合并并传播删除', () => {
  const now = 10_000_000;
  const local = [
    { id: 't1', text: '旧文本', done: false, updatedAt: 100, deleted: false },
    { id: 't2', text: '仅本地', done: false, updatedAt: 100, deleted: false }
  ];
  const remote = [
    { id: 't1', text: '新文本', done: true, updatedAt: 200, deleted: false },
    { id: 't3', text: '仅远端', done: false, updatedAt: 100, deleted: false }
  ];
  const merged = mergeTodos(local, remote, now);
  const byId = Object.fromEntries(merged.map(t => [t.id, t]));
  assert.equal(byId.t1.text, '新文本');
  assert.equal(byId.t1.done, true);
  assert.ok(byId.t2);
  assert.ok(byId.t3);

  // 远端删除（更新）应覆盖本地旧版本
  const remoteDeleted = [{ id: 't2', text: '仅本地', done: false, updatedAt: 500, deleted: true }];
  const merged2 = mergeTodos(local, remoteDeleted, now);
  assert.equal(merged2.find(t => t.id === 't2').deleted, true);

  // 时间相同：删除优先，避免"删了又复活"
  const tie = mergeTodos(
    [{ id: 't4', text: 'x', done: false, updatedAt: 100, deleted: false }],
    [{ id: 't4', text: 'x', done: false, updatedAt: 100, deleted: true }],
    now
  );
  assert.equal(tie.find(t => t.id === 't4').deleted, true);
});

test('pruneTodos 清理超过 30 天的删除墓碑，保留未删除项', () => {
  const now = 100_000_000_000;
  const oldDeleted = { id: 'old', text: 'x', done: false, updatedAt: now - TODO_TOMBSTONE_MAX_AGE_MS - 1, deleted: true };
  const freshDeleted = { id: 'fresh', text: 'y', done: false, updatedAt: now - 1000, deleted: true };
  const active = { id: 'act', text: 'z', done: false, updatedAt: now - TODO_TOMBSTONE_MAX_AGE_MS - 1, deleted: false };
  const out = pruneTodos([oldDeleted, freshDeleted, active], now);
  assert.deepEqual(out.map(t => t.id).sort(), ['act', 'fresh']);
});

test('图标文件内容不含易变 updatedAt，图标未变化时跨次推送哈希一致', async () => {
  const { hashString } = await import('../js/shared/net.js');
  const icon = 'data:image/webp;base64,' + 'D'.repeat(40);
  const build = nowTs => buildGistFilesPayload({
    rawBms: [{ id: 'b1', space: 'ai', group: 'g', title: 'T', url: 'https://example.com/a', desc: '', customIcon: icon }],
    spaceGroups: {}, todos: [], memo: '', tombstones: {}, nowTs, settings: { customLogo: '' }
  });
  const f1 = build(1000);
  const f2 = build(999999);
  assert.equal(f1['personal_workspace_icons.json'].content, f2['personal_workspace_icons.json'].content);
  assert.equal(hashString(f1['personal_workspace_icons.json'].content), hashString(f2['personal_workspace_icons.json'].content));
});

test('resolveGistFileContent 支持 truncated 文件经 raw_url 拉取完整正文且不携带 Authorization', async () => {
  const fullMain = JSON.stringify({
    updatedAt: 777,
    bookmarks: [{ id: 'r1', space: 'ai', group: 'g', title: 'Truncated', url: 'https://example.com/r', desc: '' }],
    settings: { customLogo: '' },
    tombstones: {}
  });
  const fullIcons = JSON.stringify({ customLogo: '', icons: { 'example.com/r': 'data:image/png;base64,AAAA' } });
  const calls = [];
  const fetcher = async (url, opts) => {
    calls.push({ url, headers: opts.headers || {} });
    if (url.includes('raw-main')) return { ok: true, status: 200, text: async () => fullMain };
    if (url.includes('raw-icons')) return { ok: true, status: 200, text: async () => fullIcons };
    return { ok: false, status: 404, text: async () => '' };
  };
  const gistJson = {
    files: {
      'personal_workspace_sync.json': {
        filename: 'personal_workspace_sync.json',
        truncated: true,
        content: fullMain.slice(0, 12),
        raw_url: 'https://gist.githubusercontent.com/user/abc/raw-main'
      },
      'personal_workspace_icons.json': {
        filename: 'personal_workspace_icons.json',
        truncated: true,
        content: '{"icons":',
        raw_url: 'https://gist.githubusercontent.com/user/abc/raw-icons'
      }
    }
  };
  const parsed = await parseGistFilesPayload(gistJson, { fetcher });
  assert.equal(parsed.updatedAt, 777);
  assert.equal(parsed.bookmarks[0].title, 'Truncated');
  assert.equal(parsed.bookmarks[0].customIcon, 'data:image/png;base64,AAAA');
  assert.equal(calls.length, 2);
  for (const c of calls) {
    assert.equal(c.headers.Authorization, undefined, 'raw_url 请求不得携带 Authorization');
    assert.equal(c.headers.authorization, undefined);
  }
});

test('resolveGistFileContent 拒绝非白名单 raw_url 并在 401/403/404 时受控报错并写诊断日志', async () => {
  clearDiagnostics();
  assert.equal(isAllowedGistRawUrl('https://gist.githubusercontent.com/a/b/raw'), true);
  assert.equal(isAllowedGistRawUrl('http://gist.githubusercontent.com/a/b/raw'), false);
  assert.equal(isAllowedGistRawUrl('https://evil.example.com/raw'), false);
  assert.equal(isAllowedGistRawUrl('http://127.0.0.1:8080/raw'), true);
  assert.equal(isAllowedGistRawUrl('javascript:alert(1)'), false);

  await assert.rejects(
    () => resolveGistFileContent({ truncated: true, raw_url: 'https://evil.example.com/steal' }, { fetcher: async () => ({ ok: true, text: async () => '' }) }),
    /不受信任/
  );
  assert.ok(getDiagnostics().some(l => l.category === 'sync' && l.level === 'error'));

  for (const status of [401, 403, 404]) {
    await assert.rejects(
      () => resolveGistFileContent(
        { truncated: true, raw_url: 'https://gist.githubusercontent.com/u/a/raw' },
        { fetcher: async () => ({ ok: false, status, text: async () => '' }) }
      ),
      new RegExp(`HTTP ${status}`)
    );
  }
  assert.ok(getDiagnostics().filter(l => l.category === 'sync' && l.level === 'error').length >= 4);
  // 非 truncated 直接返回 content，不触发网络请求
  let called = 0;
  const plain = await resolveGistFileContent({ content: '{"a":1}', truncated: false }, { fetcher: async () => { called++; return { ok: true, text: async () => '' }; } });
  assert.equal(plain, '{"a":1}');
  assert.equal(called, 0);
  clearDiagnostics();
});

test('buildGhHeaders 仅在提供 ifNoneMatch 时附带 If-None-Match', () => {
  const plain = buildGhHeaders('tok');
  assert.equal(plain['If-None-Match'], undefined);
  assert.equal(plain.Authorization, 'Bearer tok');
  const cond = buildGhHeaders('tok', { ifNoneMatch: '"etag-1"' });
  assert.equal(cond['If-None-Match'], '"etag-1"');
});

test('extractGistRevision / getResponseEtag 提取远端锚点', () => {
  assert.equal(extractGistRevision({ history: [{ version: 'rev-1' }] }), 'rev-1');
  assert.equal(extractGistRevision({ history: [] }), '');
  assert.equal(extractGistRevision(null), '');
  const res = { headers: { get: name => (name.toLowerCase() === 'etag' ? '"etag-9"' : null) } };
  assert.equal(getResponseEtag(res), '"etag-9"');
  assert.equal(getResponseEtag({}), '');
  assert.equal(getResponseEtag(null), '');
});

test('isRemoteGistChanged 优先使用服务端 revision，缺失时回退 updatedAt', () => {
  // 双方 revision 均非空：revision 变化即判定云端变动，忽略时钟倒退
  assert.equal(isRemoteGistChanged({
    lastRemoteRevision: 'rev-1',
    remoteRevision: 'rev-2',
    lastRemoteUpdatedAt: 9_999_999_999_999,
    remoteUpdatedAt: 1
  }), true);
  assert.equal(isRemoteGistChanged({
    lastRemoteRevision: 'rev-1',
    remoteRevision: 'rev-1',
    lastRemoteUpdatedAt: 1,
    remoteUpdatedAt: 9_999_999_999_999
  }), false);
  // 任一为空：回退 updatedAt 比较
  assert.equal(isRemoteGistChanged({ lastRemoteUpdatedAt: 100, remoteUpdatedAt: 200 }), true);
  assert.equal(isRemoteGistChanged({ lastRemoteUpdatedAt: 200, remoteUpdatedAt: 200 }), false);
  assert.equal(isRemoteGistChanged({ lastRemoteRevision: 'rev-1', remoteRevision: '', lastRemoteUpdatedAt: 100, remoteUpdatedAt: 200 }), true);
});
