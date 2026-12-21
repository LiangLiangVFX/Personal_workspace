/**
 * 跨端云同步多上下文 Mock E2E（Playwright + node:test）
 *
 * 启动 A / B 两个独立持久化 Chrome Profile 加载同一 MV3 扩展，
 * 通过 context.route 拦截 api.github.com/gists 模拟云端 Gist，覆盖：
 *   1. 首次创建 Gist 并上传（主数据 + 图标文件）
 *   2. B 端拉取基线
 *   3. A 端修改并上传 → B 端本地修改触发自动同步冲突横幅
 *   4. B 端「合并两边」→ 双方修改均保留并推送云端
 *   5. A 端删除书签（墓碑）→ B 端冲突合并后不会复活已删除书签
 *   6. 图标内容未变化时后续 PATCH 跳过图标文件（哈希跳过）
 *   7. 推送返回 500 时触发重试退避（retryCount + alarm），恢复后成功并清零
 */

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION_PATH = path.resolve(__dirname, '..', '..');
const GIST_ID = 'abcdef0123456789abcdef0123456789';
const MAIN_FILE = 'personal_workspace_sync.json';
const ICONS_FILE = 'personal_workspace_icons.json';

function createMockGistServer() {
  const state = {
    gistId: '',
    files: {},
    posts: [],
    patches: [],
    gets: 0,
    failNextPatch: 0,
    lastPatchFiles: null,
    truncateMain: false,
    truncateIcons: false,
    rawFetches: 0,
    rawAuthHeaders: [],
    revision: 'rev-0',
    etag: '"etag-0"',
    notModified304: 0,
    getRequests: []
  };

  const rawUrlFor = name => `https://gist.githubusercontent.com/mockuser/mockgist/raw/${encodeURIComponent(name)}`;

  const bumpVersion = () => {
    const n = Number(state.revision.replace(/^rev-/, '')) || 0;
    state.revision = `rev-${n + 1}`;
    state.etag = `"etag-${n + 1}"`;
    return { revision: state.revision, etag: state.etag };
  };

  const filesResponse = () => Object.fromEntries(
    Object.entries(state.files).map(([name, file]) => {
      const shouldTruncate = (name === MAIN_FILE && state.truncateMain) || (name === ICONS_FILE && state.truncateIcons);
      if (shouldTruncate) {
        return [name, {
          filename: name,
          content: String(file.content || '').slice(0, 24),
          truncated: true,
          raw_url: rawUrlFor(name)
        }];
      }
      return [name, { filename: name, content: file.content, truncated: false }];
    })
  );

  return {
    state,
    async handleRaw(route, request) {
      const url = new URL(request.url());
      const name = decodeURIComponent(url.pathname.split('/').pop() || '');
      state.rawFetches++;
      const headers = request.headers();
      state.rawAuthHeaders.push(headers.authorization || headers.Authorization || '');
      const file = state.files[name];
      if (!file) {
        return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
      }
      return route.fulfill({
        status: 200,
        contentType: 'text/plain',
        headers: { 'access-control-allow-origin': '*' },
        body: file.content
      });
    },
    async handle(route, request) {
      const method = request.method();
      const url = new URL(request.url());
      const pathname = url.pathname;
      const json = (status, body, extraHeaders = {}) => route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'ETag',
          ...extraHeaders
        },
        body: JSON.stringify(body)
      });

      if (method === 'POST' && pathname === '/gists') {
        const body = request.postDataJSON();
        const meta = bumpVersion();
        state.gistId = GIST_ID;
        state.files = { ...(body.files || {}) };
        state.posts.push(body);
        return json(201, { id: state.gistId, history: [{ version: meta.revision }], files: filesResponse() }, { etag: meta.etag });
      }

      if (pathname.startsWith('/gists/')) {
        const id = pathname.slice('/gists/'.length);
        if (method === 'GET') {
          state.gets++;
          const headers = request.headers();
          const ifNoneMatch = headers['if-none-match'] || '';
          state.getRequests.push({ ifNoneMatch, id });
          if (!state.gistId || id !== state.gistId) return json(404, { message: 'Not Found' });
          if (ifNoneMatch && ifNoneMatch === state.etag) {
            state.notModified304++;
            return route.fulfill({
              status: 304,
              headers: {
                'access-control-allow-origin': '*',
                'access-control-expose-headers': 'ETag',
                etag: state.etag
              }
            });
          }
          return json(200, { id: state.gistId, history: [{ version: state.revision }], files: filesResponse() }, { etag: state.etag });
        }
        if (method === 'PATCH') {
          if (state.failNextPatch > 0) {
            state.failNextPatch--;
            return json(500, { message: 'mock server error' });
          }
          const body = request.postDataJSON();
          const meta = bumpVersion();
          state.files = { ...state.files, ...(body.files || {}) };
          state.lastPatchFiles = Object.keys(body.files || {});
          state.patches.push(body);
          return json(200, { id: state.gistId, history: [{ version: meta.revision }], files: filesResponse() }, { etag: meta.etag });
        }
      }
      return json(404, { message: 'Not Found' });
    }
  };
}

async function waitFor(predicate, { timeout = 15000, interval = 120, label = 'condition' } = {}) {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeout) {
    try {
      const val = await predicate();
      if (val) return val;
    } catch (err) {
      lastError = err;
    }
    await new Promise(r => setTimeout(r, interval));
  }
  throw new Error(`waitFor timeout: ${label}${lastError ? ' (' + lastError.message + ')' : ''}`);
}

async function launchExtensionContext(userDataDir, server) {
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run',
      '--no-default-browser-check'
    ]
  });
  await context.route('https://api.github.com/gists**', route => server.handle(route, route.request()));
  await context.route('https://gist.githubusercontent.com/**', route => server.handleRaw(route, route.request()));
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const extensionId = new URL(sw.url()).host;
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message || String(err)));
  await page.goto(`chrome-extension://${extensionId}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#mainContent .bookmark-card', { timeout: 15000 });
  await page.waitForTimeout(500);
  return { context, sw, page, pageErrors };
}

async function openDataCenter(page) {
  await page.click('#openDataCenterBtn');
  await page.waitForSelector('#dataCenterModal:not(.hidden)');
  await page.waitForTimeout(150);
}

async function closeDataCenter(page) {
  await page.click('#closeDataCenterModalBtn');
  await page.waitForFunction(() => document.getElementById('dataCenterModal')?.classList.contains('hidden'));
  await page.waitForTimeout(120);
}

async function configureSync(page, token, gistId = '') {
  await openDataCenter(page);
  await page.fill('#ghTokenInput', token);
  if (gistId) await page.fill('#ghGistIdInput', gistId);
  await page.click('#ghSaveConfigBtn');
  await page.waitForTimeout(200);
  await closeDataCenter(page);
}

async function pushViaUI(page, server, expectedPatchesOrPosts) {
  await openDataCenter(page);
  await page.click('#ghPushBtn');
  await waitFor(() => server.state.patches.length + server.state.posts.length >= expectedPatchesOrPosts, { label: 'push count' });
  await page.waitForTimeout(300);
  await closeDataCenter(page);
}

async function pullViaUI(page, server) {
  const before = server.state.gets;
  await openDataCenter(page);
  await page.click('#ghPullBtn');
  await waitFor(() => server.state.gets > before, { label: 'pull GET' });
  await page.waitForTimeout(450);
  await closeDataCenter(page);
}

async function addBookmarkViaUI(page, { url, title }) {
  await page.click('#openAddBookmarkBtn');
  await page.waitForSelector('#bookmarkModal:not(.hidden)');
  // 先填标题与描述再填 URL，避免 URL blur 触发自动识别覆盖标题
  await page.fill('#bmTitle', title);
  await page.fill('#bmDesc', 'mock sync bookmark');
  await page.fill('#bmUrl', url);
  await page.click('#bookmarkForm button[type="submit"]');
  await page.waitForFunction(() => document.getElementById('bookmarkModal')?.classList.contains('hidden'), null, { timeout: 5000 });
  try {
    await waitFor(async () => {
      const list = await readLocalStorage(page, 'ws_v10_bookmarks');
      return Array.isArray(list) && list.some(b => b.title === title);
    }, { label: `bookmark ${title} saved` });
  } catch (err) {
    const list = await readLocalStorage(page, 'ws_v10_bookmarks');
    const toast = await page.locator('#toastContainer').innerText().catch(() => '');
    throw new Error(err.message + ' | titles=' + JSON.stringify((list || []).map(b => b.title).slice(0, 12)) + ' | toast=' + toast);
  }
}

async function readLocalStorage(page, key) {
  return page.evaluate(k => new Promise(resolve => chrome.storage.local.get([k], res => resolve(res[k]))), key);
}

describe('跨端云同步多上下文 Mock E2E（v13.2.0）', () => {
  let server;
  let dirA;
  let dirB;
  let A;
  let B;

  before(async () => {
    server = createMockGistServer();
    dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-sync-a-'));
    dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-sync-b-'));
    A = await launchExtensionContext(dirA, server);
    B = await launchExtensionContext(dirB, server);
  });

  after(async () => {
    if (A?.context) await A.context.close().catch(() => {});
    if (B?.context) await B.context.close().catch(() => {});
    for (const dir of [dirA, dirB]) {
      if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('完整链路：冲突检测 → 合并 → 墓碑防复活 → 图标哈希跳过 → 异常重试退避', { timeout: 120000 }, async () => {
    const tokenA = 'ghp_mocktokenA1234567890abcdef';
    const tokenB = 'ghp_mocktokenB1234567890abcdef';

    // 1) A 端首次上传创建 Gist（主数据 + 图标文件）
    await configureSync(A.page, tokenA, '');
    await openDataCenter(A.page);
    await A.page.click('#ghPushBtn');
    await waitFor(() => server.state.posts.length === 1, { label: 'POST create gist' });
    await A.page.waitForTimeout(300);
    await closeDataCenter(A.page);
    assert.ok(server.state.posts[0].files[MAIN_FILE], '首次上传应包含主数据文件');
    assert.ok(server.state.posts[0].files[ICONS_FILE], '首次上传应包含图标文件');

    // 2) B 端配置同一 Gist 并拉取基线（手动拉取禁止携带 If-None-Match）
    await configureSync(B.page, tokenB, GIST_ID);
    const getReqBeforeBPull = server.state.getRequests.length;
    await pullViaUI(B.page, server);
    const bPullRequests = server.state.getRequests.slice(getReqBeforeBPull);
    assert.ok(bPullRequests.length >= 1, '手动拉取应发出 GET');
    assert.ok(bPullRequests.every(r => !r.ifNoneMatch), '手动强制拉取不得携带 If-None-Match');
    const bCfgAfterPull = await readLocalStorage(B.page, 'ws_v10_gh_sync');
    assert.ok(bCfgAfterPull.lastRemoteEtag, '手动拉取后应持久化 lastRemoteEtag');
    assert.equal(bCfgAfterPull.lastRemoteRevision, 'rev-1', '手动拉取后应持久化 lastRemoteRevision');
    const bBookmarksBefore = await B.page.locator('#mainContent .bookmark-card').count();
    assert.ok(bBookmarksBefore >= 5, 'B 端拉取后应渲染书签卡片');

    // 3) A 端新增书签并上传
    await addBookmarkViaUI(A.page, { url: 'https://a-sync.example/', title: 'A-Sync-Mock' });
    await pushViaUI(A.page, server, 2);
    const afterAPush = JSON.parse(server.state.files[MAIN_FILE].content);
    assert.ok(afterAPush.bookmarks.some(b => b.title === 'A-Sync-Mock'), '云端应包含 A 端新增书签');
    // 等待 A 端本地变更防抖自动同步结算，避免干扰冲突计数
    await A.page.waitForTimeout(2300);
    const patchesBeforeConflict = server.state.patches.length;

    // 4) 开启 Gist 截断模拟（truncated + raw_url）：后台冲突比对与页面合并均需补拉完整正文
    server.state.truncateMain = true;
    server.state.truncateIcons = true;
    await addBookmarkViaUI(B.page, { url: 'https://b-sync.example/', title: 'B-Sync-Mock' });
    await B.page.waitForSelector('#syncConflictBanner:not(.hidden)', { timeout: 10000 });
    assert.equal(await B.page.locator('#syncConflictBanner').isVisible(), true, 'B 端应显示冲突横幅');
    assert.equal(server.state.patches.length, patchesBeforeConflict, '冲突期间不应覆盖云端');

    // 5) B 端点击「合并两边」→ 双方修改均保留并推送（合并拉取不得携带 If-None-Match）
    const getReqBeforeMerge = server.state.getRequests.length;
    await B.page.click('#conflictMergeBtn');
    await waitFor(() => server.state.patches.length > patchesBeforeConflict, { label: 'merge push' });
    await waitFor(() => B.page.locator('#syncConflictBanner').evaluate(el => el.classList.contains('hidden')), { label: 'banner hidden' });
    const mergeRequests = server.state.getRequests.slice(getReqBeforeMerge);
    assert.ok(mergeRequests.length >= 1, '冲突合并应拉取完整云端数据');
    assert.ok(mergeRequests.every(r => !r.ifNoneMatch), '冲突合并请求不得携带 If-None-Match');
    const afterMerge = JSON.parse(server.state.files[MAIN_FILE].content);
    assert.ok(afterMerge.bookmarks.some(b => b.title === 'A-Sync-Mock'), '合并结果应保留 A 端修改');
    assert.ok(afterMerge.bookmarks.some(b => b.title === 'B-Sync-Mock'), '合并结果应保留 B 端修改');
    assert.ok(server.state.rawFetches >= 2, '应通过 raw_url 补拉被截断的完整文件');
    assert.ok(server.state.rawAuthHeaders.every(h => !h), 'raw_url 补拉不得携带 Authorization 头');
    await waitFor(() => B.page.locator('#mainContent .bookmark-card').filter({ hasText: 'A-Sync-Mock' }).count().then(n => n > 0), { label: 'B has A bookmark' });

    // 6) A 端拉取合并结果（手动拉取不带 If-None-Match），随后删除书签 a3（墓碑）并上传
    const getReqBeforeAPull = server.state.getRequests.length;
    await pullViaUI(A.page, server);
    const aPullRequests = server.state.getRequests.slice(getReqBeforeAPull);
    assert.ok(aPullRequests.length >= 1 && aPullRequests.every(r => !r.ifNoneMatch), '手动拉取不得携带 If-None-Match');
    await waitFor(() => A.page.locator('#mainContent .bookmark-card').filter({ hasText: 'B-Sync-Mock' }).count().then(n => n > 0), { label: 'A has B bookmark' });
    await A.page.evaluate(() => document.activeElement?.blur?.());
    await A.page.keyboard.press('2');
    await A.page.waitForTimeout(350);
    await A.page.click('#editModeBtn');
    await A.page.waitForSelector('[data-card-action="delete"][data-bm-id="a3"]', { timeout: 5000 });
    await A.page.click('[data-card-action="delete"][data-bm-id="a3"]');
    await A.page.waitForTimeout(300);
    await A.page.click('#editModeBtn');
    await A.page.waitForTimeout(200);
    const patchesBeforeDelete = server.state.patches.length;
    await pushViaUI(A.page, server, patchesBeforeDelete + 1);
    const afterDelete = JSON.parse(server.state.files[MAIN_FILE].content);
    assert.ok(!afterDelete.bookmarks.some(b => b.id === 'a3'), '云端应已删除 a3');
    assert.ok(Object.keys(afterDelete.tombstones || {}).length > 0, '云端应包含墓碑记录');

    // 7) B 端本地修改触发冲突 → 合并 → 墓碑防复活
    await addBookmarkViaUI(B.page, { url: 'https://b-tombstone.example/', title: 'B-Tombstone-Trigger' });
    await B.page.waitForSelector('#syncConflictBanner:not(.hidden)', { timeout: 10000 });
    const patchesBeforeTombMerge = server.state.patches.length;
    await B.page.click('#conflictMergeBtn');
    await waitFor(() => server.state.patches.length > patchesBeforeTombMerge, { label: 'tombstone merge push' });
    const afterTombMerge = JSON.parse(server.state.files[MAIN_FILE].content);
    assert.ok(!afterTombMerge.bookmarks.some(b => b.id === 'a3'), '墓碑合并后 a3 不应复活');
    assert.ok(afterTombMerge.bookmarks.some(b => b.title === 'B-Tombstone-Trigger'), 'B 端新书签应保留');
    // B 端页面中也不应再出现 a3（Kimi 智能助手）
    assert.equal(await B.page.locator('#mainContent .bookmark-card[data-bm-id="a3"]').count(), 0, 'B 端页面 a3 应被移除');

    // 8) 图标哈希跳过：仅修改书签后自动同步推送，PATCH 不应包含图标文件
    await waitFor(async () => {
      const meta = await readLocalStorage(B.page, 'ws_v11_sync_meta');
      return meta && meta.dirty === false;
    }, { label: 'B merge settled' });
    await B.page.waitForTimeout(300);
    const patchBefore = server.state.patches.length;
    const notModBeforeIconPush = server.state.notModified304;
    const rawBeforeIconPush = server.state.rawFetches;
    const getReqBeforeIconPush = server.state.getRequests.length;
    await addBookmarkViaUI(B.page, { url: 'https://b-icon-hash.example/', title: 'B-Icon-Hash' });
    await waitFor(() => server.state.patches.length > patchBefore, { label: 'icon hash auto patch', timeout: 8000 });
    assert.deepEqual(server.state.lastPatchFiles, [MAIN_FILE], '图标未变化时 PATCH 应仅包含主数据文件');
    const iconPushRequests = server.state.getRequests.slice(getReqBeforeIconPush);
    assert.ok(iconPushRequests.length >= 1 && iconPushRequests.every(r => r.ifNoneMatch), '后台冲突预检应携带 If-None-Match');
    assert.ok(server.state.notModified304 > notModBeforeIconPush, '云端无变化时后台冲突预检收到 304 后应放行 PATCH');
    assert.equal(server.state.rawFetches, rawBeforeIconPush, '304 预检不得解析/补拉正文');

    // 8.5) 访问遥测隔离：点击书签只增长本地访问统计，不改书签、不触发云推送
    await waitFor(async () => {
      const meta = await readLocalStorage(B.page, 'ws_v11_sync_meta');
      return meta && meta.dirty === false;
    }, { label: 'B icon-hash settled' });
    await B.page.waitForTimeout(300);
    const patchesBeforeVisit = server.state.patches.length;
    const updatedAtBeforeVisit = await readLocalStorage(B.page, 'ws_v10_updated_at');
    const bookmarksBeforeVisit = JSON.stringify(await readLocalStorage(B.page, 'ws_v10_bookmarks'));
    const clickedId = await B.page.evaluate(() => {
      const card = document.querySelector('#mainContent .bookmark-card[data-bm-id]');
      if (!card) return '';
      const origOpen = window.open;
      window.open = () => null;
      card.click();
      window.open = origOpen;
      return card.getAttribute('data-bm-id');
    });
    assert.ok(clickedId, '应存在可点击的书签卡片');
    await waitFor(async () => {
      const stats = await readLocalStorage(B.page, 'ws_v13_visit_stats');
      return stats && Object.values(stats).some(v => v && v.count >= 1);
    }, { label: 'visit stats recorded' });
    await B.page.waitForTimeout(2300);
    assert.equal(server.state.patches.length, patchesBeforeVisit, '点击书签不得触发云推送 PATCH');
    assert.equal(await readLocalStorage(B.page, 'ws_v10_updated_at'), updatedAtBeforeVisit, '点击书签不得更新同步时间戳');
    assert.equal(JSON.stringify(await readLocalStorage(B.page, 'ws_v10_bookmarks')), bookmarksBeforeVisit, '点击书签不得改写 bookmarks');
    const visitStats = await readLocalStorage(B.page, 'ws_v13_visit_stats');
    assert.ok(Object.values(visitStats).some(v => v && v.count >= 1), '访问统计应写入独立键 ws_v13_visit_stats');

    // 9) 异常重试退避：PATCH 500 → retryCount=1 + alarm；恢复后成功清零
    server.state.failNextPatch = 1;
    const patchBeforeFail = server.state.patches.length;
    await openDataCenter(B.page);
    await B.page.click('#ghPushBtn');
    await waitFor(async () => {
      const meta = await readLocalStorage(B.page, 'ws_v11_sync_meta');
      return meta && meta.retryCount === 1;
    }, { label: 'retryCount=1' });
    const failedMeta = await readLocalStorage(B.page, 'ws_v11_sync_meta');
    assert.match(failedMeta.lastError || '', /HTTP 500/, '失败原因应记录 HTTP 500');
    assert.equal(failedMeta.dirty, true, '可重试失败应保持 dirty');
    const alarm = await B.sw.evaluate(() => new Promise(resolve => chrome.alarms.get('ws_sync_retry', a => resolve(a || null))));
    assert.ok(alarm, '应创建 ws_sync_retry 退避 alarm');
    await B.page.waitForTimeout(250);
    // 服务恢复后再次推送成功
    await B.page.click('#ghPushBtn');
    await waitFor(() => server.state.patches.length > patchBeforeFail, { label: 'recovered push' });
    await waitFor(async () => {
      const meta = await readLocalStorage(B.page, 'ws_v11_sync_meta');
      return meta && meta.retryCount === 0 && !meta.lastError;
    }, { label: 'retry reset' });
    const alarmAfter = await B.sw.evaluate(() => new Promise(resolve => chrome.alarms.get('ws_sync_retry', a => resolve(a || null))));
    assert.equal(alarmAfter, null, '成功后应清除退避 alarm');
    await B.page.waitForTimeout(250);
    await closeDataCenter(B.page);

    // 10) 启动静默拉取携带 If-None-Match 命中 304：零正文解析、静默跳过
    const bCfgBeforeReload = await readLocalStorage(B.page, 'ws_v10_gh_sync');
    assert.ok(bCfgBeforeReload.lastRemoteEtag, 'B 端应持久化 lastRemoteEtag');
    assert.ok(bCfgBeforeReload.lastRemoteRevision, 'B 端应持久化 lastRemoteRevision');
    const notModBeforeReload = server.state.notModified304;
    const rawBeforeReload = server.state.rawFetches;
    const patchesBeforeReload = server.state.patches.length;
    const getsBeforeReload = server.state.getRequests.length;
    await B.page.reload({ waitUntil: 'domcontentloaded' });
    await B.page.waitForSelector('#mainContent .bookmark-card', { timeout: 15000 });
    await waitFor(() => server.state.getRequests.length > getsBeforeReload, { label: 'startup auto pull GET' });
    await waitFor(() => server.state.notModified304 > notModBeforeReload, { label: 'startup auto pull 304' });
    const startupPullReq = server.state.getRequests[server.state.getRequests.length - 1];
    assert.equal(startupPullReq.ifNoneMatch, bCfgBeforeReload.lastRemoteEtag, 'onlyIfNewer 启动拉取应携带 If-None-Match');
    assert.equal(server.state.rawFetches, rawBeforeReload, '304 响应不得解析或补拉正文');
    assert.equal(server.state.patches.length, patchesBeforeReload, '304 静默跳过不得触发推送');

    // 11) 时钟倒退但服务端 revision 变化：仍准确触发冲突横幅且不覆盖云端
    const bCfgRollback = await readLocalStorage(B.page, 'ws_v10_gh_sync');
    await B.page.evaluate(cfg => new Promise(resolve => {
      chrome.storage.local.set({
        ws_v10_gh_sync: {
          ...cfg,
          autoSync: false,
          lastRemoteEtag: '',
          lastRemoteRevision: 'rev-stale-clock-rollback',
          lastRemoteUpdatedAt: Date.now() + 864000000
        }
      }, resolve);
    }), bCfgRollback);
    await B.page.reload({ waitUntil: 'domcontentloaded' });
    await B.page.waitForSelector('#mainContent .bookmark-card', { timeout: 15000 });
    const patchesBeforeRevisionConflict = server.state.patches.length;
    const revisionConflict = await B.page.evaluate(async () => {
      const cfg = await new Promise(r => chrome.storage.local.get(['ws_v10_gh_sync'], res => r(res.ws_v10_gh_sync)));
      await new Promise(r => chrome.storage.local.set({ ws_v10_gh_sync: { ...cfg, autoSync: true } }, r));
      return new Promise(r => chrome.runtime.sendMessage({ type: 'SYNC_PUSH', force: false }, r));
    });
    assert.equal(revisionConflict?.conflict, true, '服务端 revision 变化时应判定冲突，即使本地时钟倒退');
    assert.equal(server.state.patches.length, patchesBeforeRevisionConflict, 'revision 冲突时严禁 PATCH 覆盖云端');

    assert.deepEqual(A.pageErrors, [], `A 端页面异常: ${A.pageErrors.join(' | ')}`);
    assert.deepEqual(B.pageErrors, [], `B 端页面异常: ${B.pageErrors.join(' | ')}`);
  });

  test('会话态 Token 开关与脱敏诊断报告导出', { timeout: 60000 }, async () => {
    const page = A.page;
    const token = 'ghp_sessiononly_1234567890abcdef';
    await openDataCenter(page);
    await page.fill('#ghTokenInput', token);
    // 打开「仅当前会话保存 Token」开关（隐藏原生 checkbox，通过 click 触发 change）
    await page.locator('#ghTokenSessionOnlyToggle').evaluate(el => el.click());
    await page.waitForTimeout(400);

    const localCfg = await page.evaluate(() => new Promise(r => chrome.storage.local.get(['ws_v10_gh_sync'], res => r(res['ws_v10_gh_sync']))));
    const sessionTok = await page.evaluate(() => new Promise(r => chrome.storage.session.get(['ws_v13_session_token'], res => r(res['ws_v13_session_token']))));
    assert.equal(localCfg.token, '', '会话态模式下本地 ghSync 不应保存 Token');
    assert.equal(sessionTok, token, 'Token 应写入 chrome.storage.session');

    // 导出脱敏诊断报告（位于「维护与诊断」页签）
    await page.click('#dcTabMaintain');
    await page.waitForSelector('#dcPanelMaintain:not(.hidden)');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#dcExportDiagBtn')]);
    const filePath = await download.path();
    assert.ok(filePath, '应触发诊断报告下载');
    const content = fs.readFileSync(filePath, 'utf8');
    assert.ok(!content.includes(token), '诊断报告不得包含明文 Token');
    const report = JSON.parse(content);
    assert.equal(report.report, 'personal-workspace-diagnostics');
    assert.equal(report.settings.tokenSessionOnly, true);
    assert.ok(Array.isArray(report.logs) && report.logs.length > 0, '诊断报告应包含关键事件日志');
    assert.ok(report.logs.length <= 100, '合并日志应保留最新 100 条上限');
    assert.ok(report.logs.every(l => l.context === 'page' || l.context === 'background'), '每条日志都应标记 page/background 来源');
    assert.ok(report.logs.some(l => l.context === 'background' && l.category === 'sync'), '应合并 Service Worker 后台同步日志');
    assert.ok(report.logs.some(l => l.context === 'page' && ['migration', 'sync', 'diagnostics'].includes(l.category)), '应包含页面侧关键事件日志');

    // 刷新页面后从 chrome.storage.session 恢复 Token
    await closeDataCenter(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#mainContent .bookmark-card', { timeout: 15000 });
    await page.waitForTimeout(500);
    await openDataCenter(page);
    assert.equal(await page.inputValue('#ghTokenInput'), token, '刷新后应从会话存储恢复 Token');

    // 关闭会话态开关 → 恢复写入本地持久化并清理会话 Token
    await page.locator('#ghTokenSessionOnlyToggle').evaluate(el => el.click());
    await page.waitForTimeout(400);
    const localCfg2 = await page.evaluate(() => new Promise(r => chrome.storage.local.get(['ws_v10_gh_sync'], res => r(res['ws_v10_gh_sync']))));
    const sessionTok2 = await page.evaluate(() => new Promise(r => chrome.storage.session.get(['ws_v13_session_token'], res => r(res['ws_v13_session_token']))));
    assert.equal(localCfg2.token, token, '关闭会话态后 Token 应恢复本地持久化');
    assert.equal(sessionTok2, undefined, '关闭会话态后应清除会话 Token');
    await closeDataCenter(page);
  });
});
