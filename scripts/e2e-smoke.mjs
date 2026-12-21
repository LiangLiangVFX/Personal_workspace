/* ==========================================================================
   v13.2.0 扩展冒烟测试（Playwright + Chrome for Testing，零构建）
   运行：npm run test:e2e
   环境变量：
     E2E_HEADED=1        以有头模式运行（默认无头新 headless，支持扩展）
     E2E_CHANNEL=...     指定 Playwright channel（默认 chromium）
     E2E_EXECUTABLE=...  指定浏览器可执行文件路径（覆盖 channel）
   ========================================================================== */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extPath = root.replace(/\\/g, '/');
const results = [];

function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
}

function filterBenignConsole(text) {
  return /Failed to load resource|net::ERR|ERR_NAME|ERR_INTERNET|ERR_CONNECTION|ERR_CERT|ERR_BLOCKED|favicon\.ico/i.test(text);
}

async function main() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-ext-e2e-'));
  const launchOptions = {
    headless: process.env.E2E_HEADED !== '1',
    viewport: { width: 1440, height: 900 },
    args: [
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
      '--no-first-run',
      '--no-default-browser-check'
    ]
  };
  if (process.env.E2E_EXECUTABLE) {
    launchOptions.executablePath = process.env.E2E_EXECUTABLE;
  } else {
    launchOptions.channel = process.env.E2E_CHANNEL || 'chromium';
  }

  const context = await chromium.launchPersistentContext(userDataDir, launchOptions);
  try {
    // 1) Service Worker 与扩展页面
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host;
    check('Service Worker 启动（background.js）', sw.url().endsWith('/background.js'), sw.url());

    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    page.on('console', msg => {
      if (msg.type() === 'error' && !filterBenignConsole(msg.text())) consoleErrors.push(msg.text());
    });

    await page.goto(`chrome-extension://${extId}/index.html`);
    await page.waitForSelector('.bookmark-card', { timeout: 20000 });

    check('页面标题正确', (await page.title()).includes('个人效率工作台'), await page.title());
    const versionText = await page.locator('#appVersionBadge').textContent();
    check('版本徽标为 v13.2', /v13\.2/.test(versionText || ''), versionText || '');

    const schemaInfo = await page.evaluate(() => new Promise(resolve => chrome.storage.local.get(['ws_schema_version', 'ws_v11_icon_migrated'], res => resolve(res))));
    check('Schema 迁移版本为 3 且旧标志位已清理', schemaInfo.ws_schema_version === 3 && !('ws_v11_icon_migrated' in schemaInfo), `schema=${schemaInfo.ws_schema_version}`);

    const initialCards = await page.locator('#mainContent .bookmark-card').count();
    check('首页渲染书签卡片', initialCards >= 5, `${initialCards} 张`);

    const navInfo = await page.evaluate(() => ({
      sidebarText: document.getElementById('categoryNav')?.innerText || '',
      header: document.getElementById('sidebarGroupHeader')?.textContent || '',
      badge: document.getElementById('sidebarCountBadge')?.textContent || '',
      duplicateSpaces: document.querySelectorAll('#categoryNav [data-nav-space="ai"], #categoryNav [data-nav-space="cg"]').length
    }));
    check('左栏移除重复空间直达列表', !navInfo.sidebarText.includes('空间分组直达') && navInfo.duplicateSpaces === 0);
    check('左栏计数口径区分全部书签总数', navInfo.header === '全部书签' && Number(navInfo.badge) >= 5, `${navInfo.header} ${navInfo.badge}`);

    const panelInfo = await page.evaluate(() => {
      const panel = document.getElementById('rightTelemetryPanel');
      const order = Array.from(panel.children).map(el => {
        if (el.querySelector('#clockHM')) return 'clock';
        if (el.querySelector('#cnyDays')) return 'cny';
        if (el.querySelector('#calendarGrid')) return 'calendar';
        if (el.querySelector('#todoForm')) return 'todo';
        if (el.querySelector('#quickMemoArea')) return 'memo';
        return 'header';
      });
      const todo = document.getElementById('todoPane');
      const memo = document.getElementById('memoPane');
      const todoForm = document.getElementById('todoForm');
      const t = todoForm ? todoForm.getBoundingClientRect() : null;
      return {
        order: order.join(','),
        todoVisible: !!todo && !todo.classList.contains('hidden') && !!t && t.height > 0,
        memoVisible: !!memo && !memo.classList.contains('hidden'),
        todoInView: !!t && t.bottom <= window.innerHeight,
        vh: window.innerHeight
      };
    });
    check('右栏顺序：标题 → 时钟天气 → 春节倒计时 → 日历 → 待办 → 便签', panelInfo.order === 'header,clock,cny,calendar,todo,memo', panelInfo.order);
    const todoAfterScroll = await page.evaluate(async () => {
      document.getElementById('todoForm')?.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 80));
      const b = document.getElementById('todoForm')?.getBoundingClientRect();
      return !!b && b.height > 0 && b.top >= 0 && b.bottom <= window.innerHeight;
    });
    check('右栏可滚动查看并操作今日待办', panelInfo.todoVisible && panelInfo.memoVisible && todoAfterScroll, `vh=${panelInfo.vh}`);
    const memoAfterScroll = await page.evaluate(async () => {
      document.getElementById('clearMemoBtn')?.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 80));
      const b = document.getElementById('clearMemoBtn')?.getBoundingClientRect();
      return !!b && b.height > 0 && b.top >= 0 && b.bottom <= window.innerHeight;
    });
    check('滚动后可查看并操作便签', memoAfterScroll);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const panel = document.getElementById('rightTelemetryPanel');
      if (panel) panel.scrollTop = 0;
    });
    const calInfo = await page.evaluate(() => ({
      title: document.getElementById('calTitle')?.textContent || '',
      cells: document.querySelectorAll('#calendarGrid .cal-cell').length,
      festivals: Array.from(document.querySelectorAll('#calendarGrid .cal-festival')).map(el => el.textContent),
      weekdays: document.querySelectorAll('#calendarWeekdays .cal-weekday').length
    }));
    check('日历渲染 42 格并标注节日', calInfo.cells === 42 && calInfo.weekdays === 7 && calInfo.festivals.length > 0 && /年\d+月/.test(calInfo.title), `${calInfo.title} · ${calInfo.festivals.slice(0, 4).join('/')}`);
    const calClip = await page.evaluate(() => {
      const grid = document.getElementById('calendarGrid');
      const hint = document.getElementById('calendarHint');
      const card = grid?.closest('.specular-card');
      if (!grid || !hint || !card) return null;
      const c = card.getBoundingClientRect();
      const g = grid.getBoundingClientRect();
      const h = hint.getBoundingClientRect();
      return { cardBottom: Math.round(c.bottom), gridBottom: Math.round(g.bottom), hintBottom: Math.round(h.bottom), clipped: g.bottom > c.bottom + 1 || h.bottom > c.bottom + 1 };
    });
    check('日历卡片内容完整无裁切', !!calClip && calClip.clipped === false, calClip ? `card=${calClip.cardBottom} grid=${calClip.gridBottom} hint=${calClip.hintBottom}` : '');
    const calTitleBefore = calInfo.title;
    await page.locator('#calNextBtn').click();
    await page.waitForTimeout(120);
    const calTitleNext = await page.locator('#calTitle').textContent();
    await page.locator('#calTodayBtn').click();
    await page.waitForTimeout(120);
    const calTitleBack = await page.locator('#calTitle').textContent();
    check('日历支持上下月切换与回到今天', calTitleNext !== calTitleBefore && calTitleBack === calTitleBefore, `${calTitleBefore} → ${calTitleNext}`);

    const lensLoadedBefore = await page.evaluate(() => document.documentElement.dataset.lgLensModule === 'loaded');
    check('常规打开首页不加载 WebGL2 透镜模块', lensLoadedBefore === false);

    // 2) Liquid Glass：玻璃分段标签 / 玻璃开关
    const indicator = page.locator('.lg-tabs .lg-tab-indicator');
    check('搜索引擎玻璃分段指示器已挂载', (await indicator.count()) === 1);
    const refractInfo = await indicator.evaluate(el => ({
      cls: el.classList.contains('lg-refracting'),
      bf: el.style.backdropFilter || '',
      filters: document.querySelectorAll('#lg-refract-defs filter').length,
      key: el.dataset.lgRefractKey || ''
    }));
    check('指示器启用 SVG 边缘折射滤镜', refractInfo.cls && refractInfo.bf.includes('url(') && refractInfo.filters > 0, `filter=${refractInfo.key} · 缓存 ${refractInfo.filters} 个`);
    const dockInd = page.locator('.lg-dock-indicator');
    const dockOk = (await dockInd.count()) === 1 && await dockInd.evaluate(el => el.classList.contains('lg-refracting') && (el.style.backdropFilter || '').includes('url('));
    check('空间 Dock 玻璃透镜指示器已挂载', dockOk);
    const beforeTransform = await indicator.evaluate(el => getComputedStyle(el).transform);
    await page.locator('#searchEngineTabs [data-engine="google"]').click();
    await page.waitForTimeout(480);
    const activeEngine = await page.locator('#searchEngineTabs .engine-tab-active').getAttribute('data-engine');
    const afterTransform = await indicator.evaluate(el => getComputedStyle(el).transform);
    check('引擎切换指示器滑动跟随', activeEngine === 'google' && beforeTransform !== afterTransform);
    await page.locator('#searchEngineTabs [data-engine="local"]').click();
    await page.waitForTimeout(200);

    // 2.4) 空间切换复用 Dock 原地更新（不整块重建按钮与玻璃指示器）
    const dockBefore = await page.evaluate(() => {
      const dock = document.getElementById('spaceDockBar');
      const btn = dock?.querySelector('[data-dock-space="ai"]');
      const ind = dock?.querySelector('.lg-dock-indicator');
      if (btn) btn.__dockMarker = 'keep';
      if (ind) ind.__dockMarker = 'keep';
      return { hasBtn: !!btn, hasInd: !!ind };
    });
    await page.locator('#spaceDockBar [data-dock-space="ai"]').click();
    await page.waitForTimeout(260);
    const dockAfter = await page.evaluate(() => {
      const dock = document.getElementById('spaceDockBar');
      const btn = dock?.querySelector('[data-dock-space="ai"]');
      const ind = dock?.querySelector('.lg-dock-indicator');
      const buttons = Array.from(dock?.querySelectorAll('[data-dock-space]') || []);
      return {
        sameBtn: btn?.__dockMarker === 'keep',
        active: !!btn?.classList.contains('dock-item-active'),
        sameInd: ind?.__dockMarker === 'keep',
        indicatorCount: dock?.querySelectorAll('.lg-dock-indicator').length || 0,
        noResidualBorder: buttons.every(b => b.classList.contains('border-transparent') && getComputedStyle(b).borderColor === 'rgba(0, 0, 0, 0)')
      };
    });
    check('空间切换原地更新 Dock（不整块重建按钮与指示器，且无残留描边白框）', dockBefore.hasBtn && dockBefore.hasInd && dockAfter.sameBtn && dockAfter.active && dockAfter.sameInd && dockAfter.indicatorCount === 1 && dockAfter.noResidualBorder, JSON.stringify(dockAfter));
    await page.locator('#spaceDockBar [data-dock-space="home"]').click();
    await page.waitForTimeout(260);

    const cardCv = await page.evaluate(() => {
      const card = document.querySelector('#mainContent .bookmark-card');
      return card ? getComputedStyle(card).contentVisibility : '';
    });
    check('书签卡片启用 content-visibility: auto', cardCv === 'auto', cardCv);

    // 2.5) 搜索区：⌘K 可点击入口与空闲态筛选按钮
    const cmdKBtn = await page.locator('#searchCmdKBtn').count();
    await page.locator('#searchCmdKBtn').click();
    await page.waitForSelector('#commandPalette:not(.hidden)', { timeout: 3000 });
    const cmdKOpened = await page.locator('#commandPalette').evaluate(el => !el.classList.contains('hidden'));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    check('搜索框 ⌘K 键帽按钮可打开命令面板', cmdKBtn === 1 && cmdKOpened);
    const idleStateEmpty = await page.evaluate(() => document.getElementById('searchSubmitBtn')?.classList.contains('is-idle'));
    await page.fill('#searchInput', 'github');
    await page.waitForTimeout(250);
    const idleStateTyping = await page.evaluate(() => document.getElementById('searchSubmitBtn')?.classList.contains('is-idle'));
    await page.fill('#searchInput', '');
    await page.waitForTimeout(250);
    const idleStateCleared = await page.evaluate(() => document.getElementById('searchSubmitBtn')?.classList.contains('is-idle'));
    check('搜索筛选按钮空闲态弱化、输入后恢复强调色', idleStateEmpty === true && idleStateTyping === false && idleStateCleared === true);

    // 3) 主题切换
    const initialDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    await page.locator('#themeBtn').click();
    const themeDuring = await page.evaluate(() => {
      const card = document.querySelector('.bookmark-card');
      const durations = card ? getComputedStyle(card).transitionDuration.split(',').map(v => parseFloat(v) || 0) : [];
      return {
        noTransition: document.documentElement.classList.contains('theme-no-transition'),
        suppressed: durations.length > 0 && durations.every(v => v === 0)
      };
    });
    check('主题切换期间子元素过渡被临时抑制', themeDuring.noTransition && themeDuring.suppressed, JSON.stringify(themeDuring));
    await page.waitForTimeout(700);
    const themeAfter = await page.evaluate(() => {
      const card = document.querySelector('.bookmark-card');
      const durations = card ? getComputedStyle(card).transitionDuration.split(',').map(v => parseFloat(v) || 0) : [];
      return {
        noTransition: document.documentElement.classList.contains('theme-no-transition'),
        restored: durations.some(v => v > 0),
        dark: document.documentElement.classList.contains('dark')
      };
    });
    check('主题切换完成后恢复过渡且无残留类名', !themeAfter.noTransition && themeAfter.restored);
    check('主题切换按钮生效', initialDark !== themeAfter.dark);
    await page.locator('#themeBtn').click();
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      for (let i = 0; i < 5; i++) document.getElementById('themeBtn')?.click();
    });
    await page.waitForTimeout(900);
    const rapidTheme = await page.evaluate(() => ({
      noTransition: document.documentElement.classList.contains('theme-no-transition'),
      animating: document.documentElement.classList.contains('theme-animating')
    }));
    check('快速连点主题 5 次后无残留临时类', !rapidTheme.noTransition && !rapidTheme.animating, JSON.stringify(rapidTheme));

    // 4) 站内搜索与无结果状态
    await page.fill('#searchInput', 'github');
    await page.waitForTimeout(450);
    const searchCards = await page.locator('#mainContent .bookmark-card').count();
    check('站内搜索命中书签', searchCards >= 1, `${searchCards} 条`);
    await page.fill('#searchInput', 'zzzz-no-such-bookmark-9999');
    await page.waitForTimeout(450);
    const emptyCards = await page.locator('#mainContent .bookmark-card').count();
    check('无结果时展示空状态', emptyCards === 0, `${emptyCards} 条`);
    await page.fill('#searchInput', '');
    await page.waitForTimeout(350);

    // 5) 全局命令面板（Ctrl/Cmd + K）
    const modKey = process.platform === 'darwin' ? 'Meta' : 'Control';
    const openPalette = async query => {
      await page.keyboard.press(`${modKey}+k`);
      await page.waitForSelector('#commandPalette:not(.hidden)', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'cpInput', { timeout: 3000 });
      await page.locator('#cpInput').fill(query);
      await page.waitForTimeout(220);
    };

    await openPalette('json');
    const cpText = await page.locator('#cpResults').innerText();
    check('命令面板聚合工具结果', cpText.includes('JSON'));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    check('Esc 关闭命令面板', await page.locator('#commandPalette').evaluate(el => el.classList.contains('hidden')));

    await openPalette('> 暗色');
    const cmdText = await page.locator('#cpResults').innerText();
    check('命令面板 > 快捷指令匹配', cmdText.includes('切换深色'), cmdText.replace(/\s+/g, ' ').slice(0, 60));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // 6) 工具箱懒加载 + 玻璃滑块 + Prompt 片段库
    await page.locator('h1').first().click();
    await page.keyboard.press('6');
    await page.waitForSelector('.bookmark-card[data-open-tool="json"]', { timeout: 5000 });
    await page.locator('.bookmark-card[data-open-tool="json"]').click();
    await page.waitForSelector('#toolModal:not(.hidden)', { timeout: 5000 });
    await page.fill('#jsonInput', '{"b":2,"a":1}');
    await page.locator('[data-tool-btn="json-pretty"]').click();
    const jsonStatus = await page.locator('#jsonStatus').innerText();
    check('JSON 工具懒加载并格式化', jsonStatus.includes('校验通过'), jsonStatus);
    await page.locator('#closeToolModalBtn').click();
    await page.waitForTimeout(150);

    await page.evaluate(() => {
      window.__wsRoTrack = [];
      const NativeRO = window.ResizeObserver;
      window.ResizeObserver = class extends NativeRO {
        constructor(cb) { super(cb); this.__disconnected = false; window.__wsRoTrack.push(this); }
        disconnect() { this.__disconnected = true; return super.disconnect(); }
      };
    });
    await page.locator('.bookmark-card[data-open-tool="converter"]').click();
    await page.waitForSelector('#toolModal:not(.hidden)', { timeout: 5000 });
    const sliderCount = await page.locator('#toolModalBody .lg-slider').count();
    check('玻璃滑块增强（图片格式转换器）', sliderCount >= 1, `${sliderCount} 个`);
    await page.locator('#closeToolModalBtn').click();
    await page.waitForTimeout(150);
    const roLeak = await page.evaluate(() => ({
      total: window.__wsRoTrack.length,
      leaked: window.__wsRoTrack.filter(ro => !ro.__disconnected).length
    }));
    check('工具弹窗关闭后 ResizeObserver 已 disconnect()', roLeak.total >= 1 && roLeak.leaked === 0, `total=${roLeak.total} leaked=${roLeak.leaked}`);

    await page.locator('.bookmark-card[data-open-tool="prompt"]').click();
    await page.waitForSelector('#toolModal:not(.hidden)', { timeout: 5000 });
    await page.locator('#plNewBtn').click();
    await page.fill('#plContent', 'hello {{name}}');
    await page.waitForSelector('[data-pl-var="name"]', { timeout: 3000 });
    await page.fill('[data-pl-var="name"]', 'World');
    const previewText = await page.locator('#plPreview').innerText();
    check('Prompt 片段库变量模板渲染', previewText.includes('hello World'), previewText);
    await page.locator('#closeToolModalBtn').click();
    await page.waitForTimeout(150);

    // 7) 数据中心：玻璃开关 + 滑动确认条（WebGL2 透镜降级安全）
    await page.locator('#openDataCenterBtn').click();
    await page.waitForSelector('#dataCenterModal:not(.hidden)', { timeout: 5000 });
    const fontAudit = await page.evaluate(() => {
      const minFontIn = root => {
        let min = Infinity;
        root.querySelectorAll('*').forEach(el => {
          const hasText = Array.from(el.childNodes).some(n => n.nodeType === 3 && (n.nodeValue || '').trim());
          if (!hasText) return;
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs > 0 && fs < min) min = fs;
        });
        return min === Infinity ? 12 : min;
      };
      const nav = document.getElementById('categoryNav');
      const modal = document.getElementById('dataCenterModal');
      return {
        navMin: nav ? minFontIn(nav) : 0,
        modalMin: modal ? minFontIn(modal) : 0,
        ping: document.querySelectorAll('.animate-ping').length
      };
    });
    check('左栏与数据中心文本字号不低于 12px 且无常驻 ping 动画', fontAudit.navMin >= 12 && fontAudit.modalMin >= 12 && fontAudit.ping === 0, JSON.stringify(fontAudit));
    const dcTabCount = await page.locator('#dcTabs .dc-tab').count();
    const dcDefaultPanel = await page.evaluate(() => !document.getElementById('dcPanelSync')?.classList.contains('hidden'));
    check('数据中心 4 页签且默认停留在云同步', dcTabCount === 4 && dcDefaultPanel, `${dcTabCount} 个页签`);
    await page.locator('#dcTabSync').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(180);
    const tabKb = await page.evaluate(() => ({
      active: document.querySelector('#dcTabs .dc-tab-active')?.getAttribute('data-dc-tab'),
      importVisible: !document.getElementById('dcPanelImport')?.classList.contains('hidden'),
      syncHidden: document.getElementById('dcPanelSync')?.classList.contains('hidden')
    }));
    check('数据中心页签支持键盘左右切换', tabKb.active === 'import' && tabKb.importVisible && tabKb.syncHidden, `active=${tabKb.active}`);
    await page.locator('#dcTabSync').click();
    await page.waitForTimeout(150);
    const switchWrapped = await page.locator('.lg-switch #ghAutoSyncToggle.lg-switch-input').count();
    check('玻璃开关增强（自动同步）', switchWrapped === 1);
    const sessionSwitchWrapped = await page.locator('.lg-switch #ghTokenSessionOnlyToggle.lg-switch-input').count();
    const diagBtn = await page.locator('#dcExportDiagBtn').count();
    check('会话态 Token 开关与诊断导出入口存在', sessionSwitchWrapped === 1 && diagBtn === 1);
    const fadeInfo = await page.evaluate(() => {
      const body = document.getElementById('dcScrollBody');
      const fade = document.getElementById('dcScrollFade');
      if (!body || !fade) return null;
      const pe = getComputedStyle(fade).pointerEvents;
      body.scrollTop = body.scrollHeight;
      body.dispatchEvent(new Event('scroll'));
      return { pe, hiddenAtBottom: fade.classList.contains('is-hidden'), scrollable: body.scrollHeight > body.clientHeight };
    });
    check('数据中心滚动渐隐提示（pointer-events none，滚到底自动隐藏）', !!fadeInfo && fadeInfo.pe === 'none' && fadeInfo.hiddenAtBottom, `scrollable=${fadeInfo?.scrollable}`);

    await page.locator('#dcTabMaintain').click();
    await page.waitForSelector('#dcPanelMaintain:not(.hidden)', { timeout: 3000 });
    await page.locator('#dcDangerToggleBtn').click();
    await page.waitForSelector('#dcDangerBox:not(.hidden)', { timeout: 3000 });
    const dangerArrowOpen = await page.evaluate(() => {
      const arrow = document.getElementById('dcDangerArrow');
      return { svg: arrow?.querySelectorAll('svg').length || 0, rotated: !!arrow?.classList.contains('rotate-180'), text: (arrow?.textContent || '').trim() };
    });
    await page.locator('#dcDangerToggleBtn').click();
    await page.waitForTimeout(80);
    const dangerArrowClosed = await page.evaluate(() => {
      const arrow = document.getElementById('dcDangerArrow');
      return { svg: arrow?.querySelectorAll('svg').length || 0, rotated: !!arrow?.classList.contains('rotate-180') };
    });
    await page.locator('#dcDangerToggleBtn').click();
    await page.waitForSelector('#dcDangerBox:not(.hidden)', { timeout: 3000 });
    check('危险操作箭头保留内联 SVG 并通过类名旋转', dangerArrowOpen.svg === 1 && dangerArrowOpen.rotated && dangerArrowOpen.text === '' && dangerArrowClosed.svg === 1 && !dangerArrowClosed.rotated, JSON.stringify({ dangerArrowOpen, dangerArrowClosed }));
    await page.locator('#dcResetBtn').click();
    await page.waitForSelector('#dialogModal:not(.hidden)', { timeout: 5000 });
    await page.waitForSelector('#dialogSlideConfirm .lg-slide-knob', { timeout: 3000 });
    const lensInfo = await page.evaluate(() => {
      const knob = document.querySelector('.lg-slide-knob');
      const canvas = document.querySelector('.lg-slide-lens');
      const confirmHidden = document.getElementById('confirmDialogModalBtn')?.classList.contains('hidden');
      return {
        hasLens: !!knob && knob.classList.contains('has-lens'),
        canvasW: canvas ? canvas.width : 0,
        idle: knob ? knob.dataset.lgLensIdle : '',
        confirmHidden: !!confirmHidden
      };
    });
    check('破坏性弹窗出现滑动确认条', true, `WebGL2 透镜: ${lensInfo.hasLens ? '已启用' : 'CSS 降级'}，canvas ${lensInfo.canvasW}px`);
    check('滑动确认启用时隐藏红色确认按钮', lensInfo.confirmHidden === true);
    check('透镜静止时停止 rAF（零空闲 GPU）', lensInfo.idle === '1', `data-lg-lens-idle=${lensInfo.idle}`);
    const lensLoadedAfter = await page.evaluate(() => document.documentElement.dataset.lgLensModule === 'loaded');
    check('滑动确认初始化时按需加载 lens-webgl.js', lensLoadedAfter === true);
    await page.locator('.lg-slide-knob').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const ariaNow = await page.locator('.lg-slide-knob').getAttribute('aria-valuenow');
    check('滑动确认条键盘操作生效', parseInt(ariaNow || '0', 10) > 0, `aria-valuenow=${ariaNow}`);
    await page.locator('#cancelDialogModalBtn').click();
    await page.waitForTimeout(200);
    check('取消关闭确认弹窗', await page.locator('#dialogModal').evaluate(el => el.classList.contains('hidden')));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check('Esc 关闭数据中心', await page.locator('#dataCenterModal').evaluate(el => el.classList.contains('hidden')));
    const overlayInert = await page.evaluate(() => ({
      closed: document.getElementById('dataCenterModal')?.inert === true,
      palette: document.getElementById('commandPalette')?.inert === true
    }));
    check('隐藏弹窗与命令面板同步 inert（退出过渡期焦点不泄漏）', overlayInert.closed && overlayInert.palette);

    await page.locator('#openDataCenterBtn').click();
    await page.waitForSelector('#dataCenterModal:not(.hidden)', { timeout: 5000 });
    await page.locator('#dcTabMaintain').click();
    await page.waitForSelector('#dcPanelMaintain:not(.hidden)', { timeout: 3000 });
    const reopenedArrow = await page.evaluate(() => {
      const arrow = document.getElementById('dcDangerArrow');
      return {
        svg: arrow?.querySelectorAll('svg').length || 0,
        rotated: !!arrow?.classList.contains('rotate-180'),
        boxHidden: !!document.getElementById('dcDangerBox')?.classList.contains('hidden')
      };
    });
    check('重开数据中心后危险操作箭头状态复位', reopenedArrow.svg === 1 && !reopenedArrow.rotated && reopenedArrow.boxHidden, JSON.stringify(reopenedArrow));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // 8) prefers-reduced-motion 媒体查询可被系统偏好命中
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reduced = await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    check('prefers-reduced-motion 可被命中', reduced === true);
    await page.emulateMedia({ reducedMotion: null });

    // 9) 运行期错误检查
    check('无未捕获页面错误', pageErrors.length === 0, pageErrors.join(' | '));
    check('无异常控制台错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  } finally {
    await context.close().catch(() => {});
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main()
  .then(() => {
    const failed = results.filter(r => !r.ok);
    console.log(`\nE2E 冒烟结果：${results.length - failed.length}/${results.length} 通过`);
    if (failed.length > 0) {
      console.error('失败项：' + failed.map(f => f.name).join('；'));
      process.exit(1);
    }
  })
  .catch(err => {
    console.error('E2E 执行失败：', err);
    process.exit(1);
  });
