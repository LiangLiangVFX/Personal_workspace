/* ==========================================================================
   v12.2.0 视觉复审截图脚本（6 场景 2x）
   运行：node scripts/capture-ui.mjs（或 npm run capture:ui）
   输出：.workbuddy-ai/screenshots/*.png
   环境变量：CAPTURE_HEADED=1 以有头模式运行
   ========================================================================== */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extPath = root.replace(/\\/g, '/');
const outDir = path.join(root, '.workbuddy-ai', 'screenshots');
const isMac = process.platform === 'darwin';
const MOD = isMac ? 'Meta' : 'Control';

fs.mkdirSync(outDir, { recursive: true });

async function main() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-capture-ui-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: process.env.CAPTURE_CHANNEL || 'chromium',
    headless: process.env.CAPTURE_HEADED !== '1',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    args: [
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
      '--no-first-run',
      '--no-default-browser-check'
    ]
  });

  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host;
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message || String(err)));

    await page.goto(`chrome-extension://${extId}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#mainContent .bookmark-card', { timeout: 15000 });
    await page.waitForTimeout(900);

    const shot = async name => {
      const file = path.join(outDir, name);
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(`📸 ${name}`);
    };

    const isDark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));

    // 1. 浅色首页
    if (await isDark()) {
      await page.click('#themeBtn');
      await page.waitForTimeout(450);
    }
    await shot('01-home-light.png');

    // 2. 深色首页（等待主题 Toast 完全消失，避免遮挡右下角倒计时）
    await page.click('#themeBtn');
    await page.waitForTimeout(300);
    await page.waitForFunction(() => !document.querySelector('#toastContainer .toast-animate'), null, { timeout: 5000 });
    await page.waitForTimeout(200);
    await shot('02-home-dark.png');

    // 3. 全局命令面板
    await page.keyboard.press(`${MOD}+k`);
    await page.waitForSelector('#commandPalette:not(.hidden)');
    await page.waitForFunction(() => document.activeElement?.id === 'cpInput', null, { timeout: 5000 });
    await page.keyboard.type('ue5', { delay: 40 });
    await page.waitForTimeout(350);
    await shot('03-command-palette.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // 4. 数据中心弹窗
    await page.click('#openDataCenterBtn');
    await page.waitForSelector('#dataCenterModal:not(.hidden)');
    await page.waitForTimeout(450);
    await shot('04-data-center.png');

    // 5. 本地工具箱（Prompt 片段库）
    await page.click('#closeDataCenterModalBtn');
    await page.waitForTimeout(200);
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press('6');
    await page.waitForTimeout(400);
    const promptEntry = page.locator('[data-open-tool="prompt"]').first();
    await promptEntry.click();
    await page.waitForSelector('#toolModal:not(.hidden) [data-tool-root]', { timeout: 15000 });
    await page.waitForTimeout(550);
    await shot('05-tools-prompt.png');

    // 6. 破坏性滑动确认弹窗
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.click('#openDataCenterBtn');
    await page.waitForSelector('#dataCenterModal:not(.hidden)');
    await page.click('#dcTabMaintain');
    await page.waitForSelector('#dcPanelMaintain:not(.hidden)');
    await page.click('#dcDangerToggleBtn');
    await page.waitForSelector('#dcDangerBox:not(.hidden)');
    await page.click('#dcResetBtn');
    await page.waitForSelector('#dialogModal:not(.hidden) #dialogSlideConfirm:not(.hidden)');
    await page.waitForTimeout(450);
    await shot('06-slide-confirm.png');

    if (pageErrors.length > 0) {
      console.error('页面异常:', pageErrors.join(' | '));
      process.exitCode = 1;
    } else {
      console.log(`✅ 截图完成：6 张 2x PNG → ${path.relative(root, outDir)}`);
    }
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
