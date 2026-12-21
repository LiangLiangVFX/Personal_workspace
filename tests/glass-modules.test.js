import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const glassDir = path.join(ROOT, 'js', 'app', 'glass');
const facadePath = path.join(ROOT, 'js', 'app', 'liquid-glass.js');

const facade = await import('../js/app/liquid-glass.js');
const refraction = await import('../js/app/glass/refraction.js');
const springButtons = await import('../js/app/glass/spring-buttons.js');
const glassWidgets = await import('../js/app/glass/glass-widgets.js');

test('liquid-glass 门面保持既有导出签名兼容', () => {
  for (const name of [
    'clamp', 'Spring', 'prefersReducedMotion', 'prefersReducedTransparency',
    'refractionCacheKey', 'buildDisplacementMapPixels', 'supportsSvgBackdropRefraction',
    'canUseSvgRefraction', 'getRefractionFilter', 'applyRefraction', 'resetRefractionCache',
    'enhanceLiquidControls', 'disconnectLiquidControls', 'enhanceGlassTabs', 'enhanceDockTabs',
    'destroySlideToConfirm', 'mountSlideToConfirm', 'initLiquidGlass'
  ]) {
    assert.equal(typeof facade[name], 'function', `门面缺少导出 ${name}`);
  }
  assert.equal(facade.clamp, refraction.clamp);
  assert.equal(facade.buildDisplacementMapPixels, refraction.buildDisplacementMapPixels);
  assert.equal(facade.Spring, springButtons.Spring);
  assert.equal(facade.bindLiquidButtons, springButtons.bindLiquidButtons);
  assert.equal(facade.enhanceGlassTabs, glassWidgets.enhanceGlassTabs);
  assert.equal(facade.enhanceDockTabs, glassWidgets.enhanceDockTabs);
  assert.equal(facade.enhanceLiquidControls, glassWidgets.enhanceLiquidControls);
  assert.equal(facade.disconnectLiquidControls, glassWidgets.disconnectLiquidControls);
});

test('glass 子模块与门面体量均满足红线（子模块 <400 行，门面 <150 行）', () => {
  const lines = p => fs.readFileSync(p, 'utf8').split('\n').length;
  const facadeLines = lines(facadePath);
  assert.ok(facadeLines < 150, `liquid-glass.js 应 <150 行，当前 ${facadeLines}`);
  for (const name of ['refraction.js', 'spring-buttons.js', 'glass-widgets.js', 'lens-webgl.js']) {
    const p = path.join(glassDir, name);
    assert.ok(fs.existsSync(p), `缺少子模块 ${name}`);
    const n = lines(p);
    assert.ok(n < 400, `${name} 应 <400 行，当前 ${n}`);
  }
  // 旧 controls.js 已拆分清理，避免仓库残留死文件
  assert.equal(fs.existsSync(path.join(glassDir, 'controls.js')), false, '旧 glass/controls.js 应已删除');
});

test('WebGL2 透镜模块按需动态加载，门面不静态引用 lens-webgl.js', () => {
  const src = fs.readFileSync(facadePath, 'utf8');
  assert.match(src, /import\(['"]\.\/glass\/lens-webgl\.js['"]\)/);
  assert.ok(!/^\s*import\s+[^;]*from\s+['"]\.\/glass\/lens-webgl\.js['"]/m.test(src), '不得静态 import lens-webgl.js');
  // 门面不再承载 inert 无障碍逻辑
  assert.ok(!/bindOverlayInert|syncOverlayInert/.test(src));
});

test('拆分子模块纯函数行为保持稳定', () => {
  assert.equal(refraction.clamp(-1, 0, 10), 0);
  const s = new springButtons.Spring(0, { stiffness: 300, damping: 30 });
  s.target = 1;
  for (let i = 0; i < 200; i++) s.step(1 / 60);
  assert.ok(Math.abs(s.value - 1) < 0.01);
  const map = refraction.buildDisplacementMapPixels(32, 16, 8);
  assert.equal(map.width, 32);
  assert.equal(map.height, 16);
  assert.equal(map.data[(8 * 32 + 16) * 4], 128);
});
