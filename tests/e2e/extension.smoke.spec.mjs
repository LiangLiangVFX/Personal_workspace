/**
 * Playwright Chrome 扩展 E2E 冒烟测试套
 *
 * 运行前需先安装开发依赖与 Chromium（项目已使用 playwright-core）：
 *   npm install
 *   npx playwright-core install chromium
 *
 * 运行方式（已配置到 package.json 的 "test:e2e" 脚本）：
 *   node --test tests/e2e/extension.smoke.spec.mjs
 */

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXTENSION_PATH = path.resolve(__dirname, '..', '..');

const IS_MAC = process.platform === 'darwin';
const MOD_KEY = IS_MAC ? 'Meta' : 'Control';

describe('Chrome Extension E2E Smoke Suite (v12.2.0)', () => {
  let context;
  let userDataDir;
  let extensionId;
  let page;
  const consoleErrors = [];
  const pageErrors = [];

  before(async () => {
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-ext-e2e-'));

    // Chrome MV3 扩展必须使用 launchPersistentContext，且支持 --headless=new（或 headless: false）
    const headless = process.env.HEADLESS !== '0';
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
        '--no-sandbox',
      ],
    });

    // 获取 MV3 Service Worker 并解析 extensionId
    let [serviceWorker] = context.serviceWorkers();
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15_000 });
    }
    extensionId = new URL(serviceWorker.url()).host;
    assert.ok(extensionId, '应成功获取到 Chrome 扩展 ID');

    page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });

    await page.goto(`chrome-extension://${extensionId}/index.html`, {
      waitUntil: 'domcontentloaded',
    });
    // 等待主应用完成首屏渲染与默认种子书签初始化
    await page.waitForSelector('body', { state: 'visible' });
    await page.waitForTimeout(800);
  });

  after(async () => {
    if (context) {
      await context.close();
    }
    if (userDataDir && fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('1. 首屏正常渲染且无未捕获 JS 异常', async () => {
    const title = await page.title();
    assert.ok(title.length > 0, '页面应有非空标题');

    // 验证页面已渲染出书签或核心交互元素（至少存在可点击的链接或按钮）
    const interactiveCount = await page.locator('a, button').count();
    assert.ok(interactiveCount > 10, `首屏应渲染核心交互元素，当前数量: ${interactiveCount}`);

    // 图标体系：静态 data-icon 占位已全部水合为内联 SVG，首屏无系统 Emoji 文本
    const unhydrated = await page.locator('[data-icon]').count();
    assert.equal(unhydrated, 0, 'data-icon 占位应全部水合为内联 SVG');
    const inlineSvgCount = await page.locator('svg[width="1em"][height="1em"][aria-hidden="true"]').count();
    assert.ok(inlineSvgCount > 10, `首屏应渲染内联 SVG 图标，当前数量: ${inlineSvgCount}`);
    const emojiTexts = await page.evaluate(() => {
      const re = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u;
      const hits = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (re.test(node.nodeValue || '')) hits.push((node.nodeValue || '').trim().slice(0, 40));
      }
      return hits;
    });
    assert.deepEqual(emojiTexts, [], `首屏仍存在系统 Emoji 文本: ${emojiTexts.join(' | ')}`);

    assert.deepEqual(pageErrors, [], `首屏出现未捕获 pageerror: ${pageErrors.join(' | ')}`);
  });

  test('2. Ctrl/Cmd+K 全局命令面板打开、检索与 Esc 关闭', async () => {
    await page.keyboard.press(`${MOD_KEY}+k`);
    await page.waitForTimeout(200);

    // 确认焦点已进入命令面板输入框（或搜索输入）
    const activeTag = await page.evaluate(() => document.activeElement?.tagName);
    assert.equal(activeTag, 'INPUT', '按下 Ctrl/Cmd+K 后焦点应落入命令面板输入框');

    // 输入快捷指令前缀 ">" 验证无报错
    await page.keyboard.type('> 同步', { delay: 30 });
    await page.waitForTimeout(150);

    // 按 Esc 关闭面板
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert.deepEqual(pageErrors, [], `命令面板操作出现异常: ${pageErrors.join(' | ')}`);
  });

  test('3. 按 "?" 打开快捷键速查面板并按 Esc 关闭', async () => {
    // 确保焦点不在输入框内
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });

    await page.keyboard.press('Shift+?');
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    assert.deepEqual(pageErrors, [], `快捷键面板操作出现异常: ${pageErrors.join(' | ')}`);
  });

  test('4. 切换空间至「本地工具」(快捷键 6) 并触发工具模块懒加载', async () => {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });

    // 快捷键 6 切换至第 6 个空间（本地工具）
    await page.keyboard.press('6');
    await page.waitForTimeout(300);

    // 点击工具入口触发动态 import()（依次验证首个与最后一个工具，如 Prompt 片段库）
    const toolEntries = page.locator('[data-open-tool]');
    const entryCount = await toolEntries.count();
    assert.ok(entryCount >= 9, `应渲染 9 个本地工具入口，当前数量: ${entryCount}`);
    for (const idx of [0, entryCount - 1]) {
      await toolEntries.nth(idx).click();
      await page.waitForTimeout(300);
      const modalVisible = await page
        .locator('#toolModal, [data-tool-root]')
        .first()
        .isVisible()
        .catch(() => false);
      assert.ok(modalVisible, `点击第 ${idx + 1} 个工具后应打开工具弹窗`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }

    assert.deepEqual(pageErrors, [], `本地工具懒加载出现异常: ${pageErrors.join(' | ')}`);
  });

  test('5. 切换回首页聚焦 (快捷键 1) 且全程无致命 Console Error', async () => {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
    await page.keyboard.press('1');
    await page.waitForTimeout(200);

    // 过滤离线测试环境下因外网天气/远程图标请求产生的网络报错，仅拦截脚本与运行时错误
    const fatalConsoleErrors = consoleErrors.filter(
      (msg) =>
        !/Failed to fetch|net::ERR_|favicon|open-meteo|wttr\.in/i.test(msg),
    );
    assert.deepEqual(
      fatalConsoleErrors,
      [],
      `存在非网络类的 Console Error: ${fatalConsoleErrors.join(' | ')}`,
    );
  });
});