/* ==========================================================================
   Release 产物白名单与版本一致性校验（发版前门禁）
   运行：npm run release:check
   校验：
     1. manifest.json / package.json 版本一致，CHANGELOG 含对应版本条目
     2. release.yml 打包白名单与脚本白名单一致
     3. 白名单内文件全部存在，且不含测试 / 工程化 / 文档等开发文件
     4. manifest 引用的运行时文件（background / 图标）存在
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const exists = p => fs.existsSync(path.join(root, p));

const WHITELIST = ['manifest.json', 'background.js', 'index.html', 'logo.png', 'css', 'js'];
const FORBIDDEN_TOP = [
  'tests', '.github', 'node_modules', 'package.json', 'package-lock.json',
  'eslint.config.js', 'README.md', 'CHANGELOG.md', 'scripts', '.gitignore',
  '.prettierrc.json', '.prettierignore', '.workbuddy-ai'
];

const errors = [];
const fail = msg => errors.push(msg);

const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));
const changelog = read('CHANGELOG.md');
const releaseYml = read('.github/workflows/release.yml');

// 1) 版本一致性
if (manifest.version !== pkg.version) {
  fail(`版本不一致：manifest.json=${manifest.version}，package.json=${pkg.version}`);
}
if (!changelog.includes(`## v${manifest.version}`)) {
  fail(`CHANGELOG.md 缺少 v${manifest.version} 版本条目`);
}

// 2) 白名单与 release.yml 一致性
for (const entry of WHITELIST) {
  if (!releaseYml.includes(entry)) fail(`release.yml 打包命令缺少白名单条目：${entry}`);
}
for (const entry of FORBIDDEN_TOP) {
  if (WHITELIST.includes(entry)) fail(`白名单误包含开发文件：${entry}`);
  if (new RegExp(`(^|\\s)${entry.replace('.', '\\.')}(\\s|$)`).test(releaseYml) && !releaseYml.includes(`exclude`)) {
    // release.yml 的注释里可能提到排除项，只对 zip 命令行做严格判断
    const zipLine = releaseYml.split(/\r?\n/).filter(l => l.includes('zip -r')).join('\n');
    if (new RegExp(`(^|\\s)${entry.replace('.', '\\.')}(\\s|$)`).test(zipLine)) fail(`release.yml zip 命令包含开发文件：${entry}`);
  }
}

// 3) 白名单文件存在性 + 递归清点
function collect(relPath, acc = []) {
  const abs = path.join(root, relPath);
  const st = fs.statSync(abs);
  if (st.isDirectory()) {
    for (const f of fs.readdirSync(abs)) collect(path.join(relPath, f), acc);
  } else {
    acc.push({ path: relPath.replace(/\\/g, '/'), size: st.size });
  }
  return acc;
}

const files = [];
for (const entry of WHITELIST) {
  if (!exists(entry)) {
    fail(`白名单条目不存在：${entry}`);
    continue;
  }
  collect(entry, files);
}
const glassFiles = files.filter(f => f.path.startsWith('js/app/glass/'));
if (glassFiles.length === 0) fail('打包清单缺少 js/app/glass/ 子模块（liquid-glass 拆分产物）');
const REQUIRED_GLASS_FILES = ['refraction.js', 'spring-buttons.js', 'glass-widgets.js', 'lens-webgl.js'];
for (const name of REQUIRED_GLASS_FILES) {
  if (!files.some(f => f.path === `js/app/glass/${name}`)) fail(`打包清单缺少 glass 子模块：js/app/glass/${name}`);
}
if (exists('js/app/glass/controls.js')) fail('旧 js/app/glass/controls.js 应已拆分清理，不应再存在');
for (const f of files) {
  if (/^(tests|\.github|node_modules)\//.test(f.path)) fail(`白名单内混入开发目录文件：${f.path}`);
  if (/^(package(-lock)?\.json|eslint\.config|README\.md|CHANGELOG\.md|\.gitignore)/.test(f.path)) fail(`白名单内混入开发文件：${f.path}`);
}

// 4) manifest 引用文件存在性
const sw = manifest.background?.service_worker;
if (!sw || !exists(sw)) fail(`manifest 引用的 Service Worker 不存在：${sw}`);
const iconPaths = new Set([
  ...Object.values(manifest.icons || {}),
  ...(typeof manifest.action?.default_icon === 'string' ? [manifest.action.default_icon] : Object.values(manifest.action?.default_icon || {}))
]);
for (const p of iconPaths) {
  if (!exists(p)) fail(`manifest 引用的图标不存在：${p}`);
  if (!WHITELIST.some(w => p === w || p.startsWith(w + '/'))) fail(`manifest 引用的图标不在打包白名单内：${p}`);
}

const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
console.log(`版本：v${manifest.version} · 白名单条目：${WHITELIST.join(' / ')}`);
console.log(`将打包 ${files.length} 个运行时文件，共 ${(totalBytes / 1024).toFixed(1)} KB`);
console.log('排除项：' + FORBIDDEN_TOP.join(' / '));

if (errors.length > 0) {
  console.error('\n❌ Release 校验失败：');
  errors.forEach(e => console.error(' - ' + e));
  process.exit(1);
}
console.log('\n✅ Release 白名单与版本一致性校验通过');
