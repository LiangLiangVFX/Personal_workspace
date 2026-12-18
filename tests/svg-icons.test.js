import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = await import('../js/shared/svg-icons.js');
const { icon, iconizeText, splitEmojiPrefix, hydrateIcons, normalizeIconName } = mod;

test('icon() 输出统一规范的内联 SVG（1em / 1.5 描边 / aria-hidden）', () => {
  const svg = icon('search');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /width="1em" height="1em"/);
  assert.match(svg, /stroke-width="1\.5"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.match(svg, /stroke="currentColor"/);
  assert.match(svg, /fill="none"/);
});

test('品牌图标使用实心路径，未知图标回退到 circle', () => {
  const gh = icon('github');
  assert.match(gh, /fill="currentColor"/);
  assert.match(gh, /stroke="none"/);
  assert.match(gh, /stroke-width="1\.5"/);
  assert.equal(normalizeIconName('not-exist-icon'), 'circle');
  assert.match(icon('not-exist-icon'), /<circle cx="12" cy="12" r="8"\/>/);
});

test('图标库源文件体积不超过 15KB', () => {
  const size = fs.statSync(path.join(root, 'js/shared/svg-icons.js')).size;
  assert.ok(size <= 15 * 1024, `svg-icons.js 体积 ${size} 字节，超过 15KB 限制`);
});

test('splitEmojiPrefix 支持普通 Emoji 与 ZWJ 组合序列', () => {
  assert.deepEqual(splitEmojiPrefix('📁 默认分组'), { icon: 'folder', text: '默认分组' });
  assert.deepEqual(splitEmojiPrefix('🏴‍☠️ 海外 CG 宝库'), { icon: 'flag', text: '海外 CG 宝库' });
  assert.deepEqual(splitEmojiPrefix('🛠️ 本地工具'), { icon: 'wrench', text: '本地工具' });
  assert.deepEqual(splitEmojiPrefix('无前缀分组'), { icon: '', text: '无前缀分组' });
});

test('iconizeText 将 Emoji 转为内联 SVG 并转义 HTML', () => {
  const out = iconizeText('⚠️ <b>注意</b> & 完成');
  assert.ok(!/\u26A0|\uFE0F/.test(out), '输出中不应残留 Emoji 字符');
  assert.match(out, /<span class="ico-inline"><svg /);
  assert.match(out, /&lt;b&gt;注意&lt;\/b&gt; &amp; 完成/);
});

test('hydrateIcons 将 data-icon 占位替换为内联 SVG', () => {
  const el = { innerHTML: '', removed: false, getAttribute: (k) => (k === 'data-icon' ? 'home' : null), removeAttribute() { this.removed = true; } };
  const doc = { querySelectorAll: () => [el] };
  hydrateIcons(doc);
  assert.match(el.innerHTML, /<svg /);
  assert.match(el.innerHTML, /<path d="M3 10\.5 12 3l9 7\.5"\/>/);
  assert.equal(el.removed, true);
});

test('默认空间与内置工具图标均为有效语义化图标', async () => {
  const { FALLBACK_SPACES, BUILTIN_TOOLS } = await import('../js/shared/constants.js');
  for (const sp of FALLBACK_SPACES) {
    assert.notEqual(normalizeIconName(sp.icon), 'circle', `空间 ${sp.id} 图标无效: ${sp.icon}`);
  }
  for (const tool of BUILTIN_TOOLS) {
    assert.notEqual(normalizeIconName(tool.icon), 'circle', `工具 ${tool.id} 图标无效: ${tool.icon}`);
    assert.ok(!/[\u{1F000}-\u{1FAFF}]/u.test(tool.icon), `工具 ${tool.id} 仍在使用 Emoji 图标`);
  }
});
