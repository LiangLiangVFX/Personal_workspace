import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cssDir = path.join(root, 'css');
const cssFiles = fs.readdirSync(cssDir).filter(f => f.endsWith('.css'));
const cssByFile = Object.fromEntries(cssFiles.map(f => [f, fs.readFileSync(path.join(cssDir, f), 'utf8')]));
const cssText = Object.values(cssByFile).join('\n');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

function extractDefinedClasses(text) {
  const set = new Set();
  for (const m of stripComments(text).matchAll(/(?<![\d])\.((?:[a-zA-Z0-9_-]|\\.)+)/g)) {
    set.add(m[1].replace(/\\(.)/g, '$1'));
  }
  return set;
}

const definedClasses = extractDefinedClasses(cssText);
const liquidDefined = extractDefinedClasses(cssByFile['liquid-glass.css'] || '');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function collectJsFiles(dir, acc = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const s = fs.statSync(p);
    if (s.isDirectory()) collectJsFiles(p, acc);
    else if (p.endsWith('.js')) acc.push(p);
  }
  return acc;
}
const jsSources = [...collectJsFiles(path.join(root, 'js')), path.join(root, 'background.js')]
  .map(f => fs.readFileSync(f, 'utf8'));

function extractHtmlStaticClasses(source) {
  const out = new Set();
  for (const m of source.matchAll(/class="([^"]*)"/g)) {
    m[1].split(/\s+/).filter(Boolean).forEach(t => {
      if (!/[\$\{\}`]/.test(t)) out.add(t);
    });
  }
  return out;
}

test('index.html 静态类名均在 CSS 中定义（仅豁免纯结构 / JS 钩子类）', () => {
  // 这三个类只作结构标记或 JS 选择器钩子，不需要样式定义
  const hookOnly = new Set(['accent-dot', 'cockpit-shell', 'left-sidebar']);
  const missing = [...extractHtmlStaticClasses(html)]
    .filter(c => !definedClasses.has(c) && !hookOnly.has(c))
    .sort();
  assert.deepEqual(missing, [], `index.html 存在未定义样式的类名: ${missing.join(', ')}`);
});

test('Liquid Glass 的 lg-* 类名全部在 CSS 中定义，关键组件位于 liquid-glass.css', () => {
  const lgClasses = new Set();
  const addTokens = attrValue => {
    attrValue.split(/\s+/).forEach(t => {
      const clean = t.replace(/^['"`]+|['"`]+$/g, '');
      if (/^lg-[a-z0-9-]+$/.test(clean)) lgClasses.add(clean);
    });
  };
  for (const src of [html, ...jsSources]) {
    for (const m of src.matchAll(/class="([^"]*)"/g)) addTokens(m[1]);
    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) addTokens(m[1]);
    for (const m of src.matchAll(/classList\.(?:add|remove|toggle)\(\s*['"]([^'"]+)['"]/g)) addTokens(m[1]);
  }
  assert.ok(lgClasses.size >= 15, `lg-* 类数量异常: ${lgClasses.size} (${[...lgClasses].join(', ')})`);
  const missing = [...lgClasses].filter(c => !definedClasses.has(c)).sort();
  assert.deepEqual(missing, [], `未定义的 lg-* 类名: ${missing.join(', ')}`);

  const requiredLiquid = [
    'lg-tabs', 'lg-tab-indicator',
    'lg-switch', 'lg-switch-input', 'lg-switch-track', 'lg-switch-knob',
    'lg-slider', 'lg-slider-input', 'lg-slider-track', 'lg-slider-fill', 'lg-slider-thumb',
    'lg-slide', 'lg-slide-track', 'lg-slide-fill', 'lg-slide-label', 'lg-slide-knob', 'lg-slide-lens', 'lg-slide-knob-icon',
    'lg-pulling'
  ];
  const missingLiquid = requiredLiquid.filter(c => !liquidDefined.has(c));
  assert.deepEqual(missingLiquid, [], `liquid-glass.css 缺少: ${missingLiquid.join(', ')}`);
});

test('关键自定义组件类与设计令牌在 CSS 中存在', () => {
  const requiredClasses = [
    'specular-card', 'spotlight-card', 'bookmark-card',
    'engine-tab', 'engine-tab-active', 'icon-tool-btn',
    'modal-backdrop', 'modal-backdrop-top', 'modal-close-btn',
    'theme-solid-bg', 'theme-grad-bg', 'theme-badge', 'theme-text',
    'nav-drop-target', 'dragging-card', 'drag-over-card', 'section-drop-target', 'group-dragging',
    'toast-animate', 'ctx-menu-pop', 'field-input', 'field-label',
    'space-dock-shell', 'dock-item-active', 'batch-chip-active', 'kbd-active-card',
    'quick-tag-btn', 'search-box-wrap', 'command-palette-overlay'
  ];
  const missingClasses = requiredClasses.filter(c => !definedClasses.has(c));
  assert.deepEqual(missingClasses, [], `缺少组件样式: ${missingClasses.join(', ')}`);

  const requiredTokens = [
    '--accent-fill', '--accent-sec-fill', '--accent-text-light', '--accent-text-dark',
    '--lg-x', '--lg-y', '--lg-pct', '--lg-ease', '--lg-dur'
  ];
  const missingTokens = requiredTokens.filter(t => !cssText.includes(`${t}:`));
  assert.deepEqual(missingTokens, [], `缺少设计令牌: ${missingTokens.join(', ')}`);
});

test('HIG / Liquid Glass 无障碍降级规则完整存在', () => {
  const clean = stripComments(cssText);
  assert.match(clean, /prefers-reduced-motion:\s*reduce/);
  assert.match(clean, /prefers-reduced-transparency:\s*reduce/);
  assert.match(clean, /prefers-contrast:\s*more/);
  assert.match(clean, /@supports not/);
  assert.match(clean, /pointer:\s*coarse/);
  assert.match(clean, /:focus-visible/);
});
