/**
 * 手写 utilities.css 与组件类名静态校验单测
 *
 * 目的：防止在 index.html 或 js/app/**\/*.js 中误写「看似 Tailwind 合法、但 css/*.css 未实现」的幽灵类名。
 * 运行方式：npm test（自动被 node --test 发现）
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CSS_DIR = path.join(ROOT_DIR, 'css');
const JS_APP_DIR = path.join(ROOT_DIR, 'js', 'app');

/**
 * 已知合法但不在 CSS 静态选择器中直接出现的类名白名单：
 * - 纯 JS 钩子类（如 js-*、仅用于事件边界判断的结构标记）
 * - 状态切换类或由 JS 动态读取的类名
 * 若项目中有新增纯 JS 标记类，可在此补充。
 */
const IGNORE_EXACT = new Set([
  'dark',
  'light',
  'active',
  'open',
  'show',
  'hidden',
  'disabled',
  'dragging',
  'drag-over',
  'selected',
  'is-open',
  'is-active',
  'is-dragging',
  'is-loading',
  'group',
  'peer',
  // 纯结构 / JS 选择器钩子（无需样式定义）
  'accent-dot',
  'cockpit-shell',
  'left-sidebar',
  'card-action-bar',
]);

const IGNORE_PREFIXES = ['js-', 'ws-js-', 'lg-'];

/** 递归收集目录下指定后缀的文件 */
function collectFiles(dir, ext) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath, ext));
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * 剔除模板字符串插值 ${...}（支持嵌套花括号与内部字符串），
 * 避免 `class="... ${cond ? 'a' : 'b'} ..."` 把引号和表达式误当成类名。
 */
function stripTemplateInterpolations(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    if (source[i] === '$' && source[i + 1] === '{') {
      let depth = 1;
      i += 2;
      while (i < source.length && depth > 0) {
        const ch = source[i];
        if (ch === "'" || ch === '"' || ch === '`') {
          const quote = ch;
          i++;
          while (i < source.length && source[i] !== quote) {
            if (source[i] === '\\') i++;
            i++;
          }
          i++;
          continue;
        }
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        i++;
      }
      out += ' ';
      continue;
    }
    out += source[i];
    i++;
  }
  return out;
}

/**
 * 从所有 css/*.css 文件中提取已定义的类名集合
 * 支持还原 CSS 转义字符（如 .dark\:text-slate-500 -> dark:text-slate-500，.w-1\/2 -> w-1/2）
 */
function extractDefinedCssClasses() {
  const defined = new Set();
  const cssFiles = collectFiles(CSS_DIR, '.css');

  // 匹配选择器中的 .class-name（允许反斜杠转义任意字符）
  const classRegex = /\.((?:\\.|[a-zA-Z0-9_-])+)/g;

  for (const file of cssFiles) {
    // 剔除注释与属性值中的内容，避免把小数（如 0.5rem）或 URL 误识别为类名
    const raw = fs.readFileSync(file, 'utf8');
    const stripped = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\{[^{}]*\}/g, ' {} ');

    let match;
    while ((match = classRegex.exec(stripped)) !== null) {
      const unescaped = match[1].replace(/\\(.)/g, '$1');
      // 排除纯数字开头（如小数点残片）
      if (!/^\d/.test(unescaped)) {
        defined.add(unescaped);
      }
    }
  }
  return defined;
}

/**
 * 从 HTML / JS 文件中提取静态 class="..." 中的类名
 * 自动跳过包含模板插值 ${...} 的动态片段，并过滤明显非类名的字符片段
 */
function extractUsedClasses(filePath) {
  const content = stripTemplateInterpolations(fs.readFileSync(filePath, 'utf8'));
  const used = [];
  const attrRegex = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const validClassToken = /^-?[a-zA-Z_][a-zA-Z0-9_:/.[\]%#(),!-]*$/;

  let match;
  while ((match = attrRegex.exec(content)) !== null) {
    const classStr = match[1] ?? match[2] ?? '';
    for (const token of classStr.split(/\s+/)) {
      const cls = token.trim();
      if (!cls) continue;
      // 跳过模板字符串插值或明显非类名片段
      if (cls.includes('${') || cls.includes('}') || cls.includes('{{')) continue;
      if (!validClassToken.test(cls)) continue;
      used.push(cls);
    }
  }
  return used;
}

test('HTML 与 js/app 中的静态类名均已在 css/*.css 中定义（防止幽灵类名）', () => {
  const definedClasses = extractDefinedCssClasses();
  assert.ok(
    definedClasses.size > 50,
    `应从 css/*.css 解析出足够多的类名，当前仅解析到 ${definedClasses.size} 个`,
  );

  const targetFiles = [
    path.join(ROOT_DIR, 'index.html'),
    ...collectFiles(JS_APP_DIR, '.js'),
  ].filter((f) => fs.existsSync(f));

  const missingMap = new Map();

  for (const file of targetFiles) {
    const relPath = path.relative(ROOT_DIR, file);
    const usedClasses = extractUsedClasses(file);

    for (const cls of usedClasses) {
      if (definedClasses.has(cls)) continue;
      if (IGNORE_EXACT.has(cls)) continue;
      if (IGNORE_PREFIXES.some((prefix) => cls.startsWith(prefix))) continue;

      if (!missingMap.has(cls)) {
        missingMap.set(cls, new Set());
      }
      missingMap.get(cls).add(relPath);
    }
  }

  if (missingMap.size > 0) {
    const report = [...missingMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cls, files]) => `  - .${cls}  (使用于: ${[...files].join(', ')})`)
      .join('\n');

    assert.fail(
      `发现 ${missingMap.size} 个未在 css/*.css 中定义的幽灵类名（若为纯 JS 钩子请加入 IGNORE_EXACT）：\n${report}`,
    );
  }
});

const cssFiles = fs.readdirSync(CSS_DIR).filter((f) => f.endsWith('.css'));
const cssByFile = Object.fromEntries(
  cssFiles.map((f) => [f, fs.readFileSync(path.join(CSS_DIR, f), 'utf8')]),
);
const cssText = Object.values(cssByFile).join('\n');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function extractDefinedClasses(text) {
  const set = new Set();
  for (const m of stripComments(text).matchAll(/(?<![\d])\.((?:[a-zA-Z0-9_-]|\\.)+)/g)) {
    set.add(m[1].replace(/\\(.)/g, '$1'));
  }
  return set;
}

const definedClasses = extractDefinedClasses(cssText);
const liquidDefined = extractDefinedClasses(cssByFile['liquid-glass.css'] || '');
const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');

function collectJsFiles(dir, acc = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const s = fs.statSync(p);
    if (s.isDirectory()) collectJsFiles(p, acc);
    else if (p.endsWith('.js')) acc.push(p);
  }
  return acc;
}
const jsSources = [
  ...collectJsFiles(path.join(ROOT_DIR, 'js')),
  path.join(ROOT_DIR, 'background.js'),
].map((f) => fs.readFileSync(f, 'utf8'));

function extractHtmlStaticClasses(source) {
  const out = new Set();
  for (const m of source.matchAll(/class="([^"]*)"/g)) {
    m[1]
      .split(/\s+/)
      .filter(Boolean)
      .forEach((t) => {
        if (!/[\$\{\}`]/.test(t)) out.add(t);
      });
  }
  return out;
}

test('index.html 静态类名均在 CSS 中定义（仅豁免纯结构 / JS 钩子类）', () => {
  // 这三个类只作结构标记或 JS 选择器钩子，不需要样式定义
  const hookOnly = new Set(['accent-dot', 'cockpit-shell', 'left-sidebar']);
  const missing = [...extractHtmlStaticClasses(html)]
    .filter((c) => !definedClasses.has(c) && !hookOnly.has(c))
    .sort();
  assert.deepEqual(missing, [], `index.html 存在未定义样式的类名: ${missing.join(', ')}`);
});

test('Liquid Glass 的 lg-* 类名全部在 CSS 中定义，关键组件位于 liquid-glass.css', () => {
  const lgClasses = new Set();
  const addTokens = (attrValue) => {
    attrValue.split(/\s+/).forEach((t) => {
      const clean = t.replace(/^['"`]+|['"`]+$/g, '');
      if (/^lg-[a-z0-9-]+$/.test(clean)) lgClasses.add(clean);
    });
  };
  for (const src of [html, ...jsSources]) {
    for (const m of src.matchAll(/class="([^"]*)"/g)) addTokens(m[1]);
    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) addTokens(m[1]);
    for (const m of src.matchAll(/classList\.(?:add|remove|toggle)\(\s*['"]([^'"]+)['"]/g))
      addTokens(m[1]);
  }
  assert.ok(
    lgClasses.size >= 15,
    `lg-* 类数量异常: ${lgClasses.size} (${[...lgClasses].join(', ')})`,
  );
  const missing = [...lgClasses].filter((c) => !definedClasses.has(c)).sort();
  assert.deepEqual(missing, [], `未定义的 lg-* 类名: ${missing.join(', ')}`);

  const requiredLiquid = [
    'lg-tabs',
    'lg-tab-indicator',
    'lg-switch',
    'lg-switch-input',
    'lg-switch-track',
    'lg-switch-knob',
    'lg-slider',
    'lg-slider-input',
    'lg-slider-track',
    'lg-slider-fill',
    'lg-slider-thumb',
    'lg-slide',
    'lg-slide-track',
    'lg-slide-fill',
    'lg-slide-label',
    'lg-slide-knob',
    'lg-slide-lens',
    'lg-slide-knob-icon',
    'lg-pulling',
    'lg-dock-indicator',
    'lg-tab-indicator',
    'lg-refracting',
  ];
  const missingLiquid = requiredLiquid.filter((c) => !liquidDefined.has(c));
  assert.deepEqual(missingLiquid, [], `liquid-glass.css 缺少: ${missingLiquid.join(', ')}`);
});

test('关键自定义组件类与设计令牌在 CSS 中存在', () => {
  const requiredClasses = [
    'specular-card',
    'spotlight-card',
    'bookmark-card',
    'engine-tab',
    'engine-tab-active',
    'icon-tool-btn',
    'modal-backdrop',
    'modal-backdrop-top',
    'modal-close-btn',
    'theme-solid-bg',
    'theme-grad-bg',
    'theme-badge',
    'theme-text',
    'nav-drop-target',
    'dragging-card',
    'drag-over-card',
    'section-drop-target',
    'group-dragging',
    'toast-animate',
    'ctx-menu-pop',
    'field-input',
    'field-label',
    'space-dock-shell',
    'dock-item-active',
    'batch-chip-active',
    'kbd-active-card',
    'quick-tag-btn',
    'search-box-wrap',
    'command-palette-overlay',
    'dc-scroll-wrap',
    'dc-scroll-body',
    'dc-scroll-fade',
    'dc-tabs',
    'dc-tab',
    'dc-tab-active',
    'dc-tab-panel',
    'search-submit-btn',
    'search-cmdk-btn',
    'keycap',
    'ico',
    'ico-inline',
  ];
  const missingClasses = requiredClasses.filter((c) => !definedClasses.has(c));
  assert.deepEqual(missingClasses, [], `缺少组件样式: ${missingClasses.join(', ')}`);

  const requiredTokens = [
    '--accent-fill',
    '--accent-sec-fill',
    '--accent-text-light',
    '--accent-text-dark',
    '--lg-x',
    '--lg-y',
    '--lg-pct',
    '--lg-ease',
    '--lg-dur',
  ];
  const missingTokens = requiredTokens.filter((t) => !cssText.includes(`${t}:`));
  assert.deepEqual(missingTokens, [], `缺少设计令牌: ${missingTokens.join(', ')}`);
});

test('Liquid Glass 拆分后的子模块已纳入类名扫描且旧 controls.js 已清理', () => {
  const glassDir = path.join(ROOT_DIR, 'js', 'app', 'glass');
  for (const name of ['refraction.js', 'spring-buttons.js', 'glass-widgets.js', 'lens-webgl.js']) {
    assert.ok(fs.existsSync(path.join(glassDir, name)), `缺少 glass 子模块 ${name}`);
  }
  assert.equal(fs.existsSync(path.join(glassDir, 'controls.js')), false, '旧 glass/controls.js 应已删除');
  const jsFiles = collectJsFiles(path.join(ROOT_DIR, 'js'));
  for (const name of ['spring-buttons.js', 'glass-widgets.js']) {
    assert.ok(jsFiles.some(f => f.endsWith(name)), `${name} 应纳入静态类名扫描范围`);
  }
});

test('HIG / Liquid Glass 无障碍降级规则完整存在', () => {
  const clean = stripComments(cssText);
  assert.match(clean, /prefers-reduced-motion:\s*reduce/);
  assert.match(clean, /prefers-reduced-transparency:\s*reduce/);
  assert.match(clean, /prefers-contrast:\s*more/);
  assert.match(clean, /@supports not/);
  assert.match(clean, /pointer:\s*coarse/);
  assert.match(clean, /:focus-visible/);
  assert.match(clean, /\.dc-scroll-fade\s*\{[^}]*pointer-events:\s*none/);
  assert.match(clean, /\.dc-scroll-fade\.is-hidden/);
  assert.match(clean, /\.search-submit-btn\.is-idle/);
  assert.match(clean, /\.dc-tabs \.dc-tab-active/);
});
