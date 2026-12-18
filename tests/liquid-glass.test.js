import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Spring,
  clamp,
  prefersReducedMotion,
  prefersReducedTransparency,
  supportsSvgBackdropRefraction,
  refractionCacheKey,
  buildDisplacementMapPixels,
  canUseSvgRefraction
} from '../js/app/liquid-glass.js';

test('clamp 限制数值范围', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
});

test('Spring 收敛到目标值并保持静止', () => {
  const s = new Spring(1, { stiffness: 300, damping: 30 });
  s.target = 1.07;
  let steps = 0;
  while (!s.settled && steps < 2000) {
    s.step(1 / 60);
    steps++;
  }
  assert.ok(s.settled, 'spring should settle');
  assert.ok(Math.abs(s.value - 1.07) < 0.01);
  assert.ok(steps < 600);
});

test('Spring 欠阻尼时产生果冻回弹（越过目标）', () => {
  const s = new Spring(1, { stiffness: 420, damping: 14 });
  s.target = 1.07;
  let maxValue = s.value;
  for (let i = 0; i < 120; i++) {
    s.step(1 / 60);
    maxValue = Math.max(maxValue, s.value);
  }
  assert.ok(maxValue > 1.075, `expected overshoot, got max ${maxValue}`);
  assert.ok(Math.abs(s.value - 1.07) < 0.01);
});

test('Spring 目标回归 0 时回到原位', () => {
  const s = new Spring(0, { stiffness: 260, damping: 18 });
  s.target = 10;
  for (let i = 0; i < 30; i++) s.step(1 / 60);
  s.target = 0;
  for (let i = 0; i < 400; i++) s.step(1 / 60);
  assert.ok(Math.abs(s.value) < 0.01);
});

test('prefersReducedMotion 在无 matchMedia 环境安全返回 false', () => {
  assert.equal(prefersReducedMotion(), false);
});


test('prefersReducedTransparency / supportsSvgBackdropRefraction 在无浏览器环境安全返回 false', () => {
  assert.equal(prefersReducedTransparency(), false);
  assert.equal(supportsSvgBackdropRefraction(), false);
  assert.equal(canUseSvgRefraction(), false);
});

test('refractionCacheKey 归一化尺寸并四舍五入', () => {
  assert.equal(refractionCacheKey(99.6, 28.2, 14.1), '100x28r14');
  assert.equal(refractionCacheKey(4, 4, 0), '8x8r0');
  assert.equal(refractionCacheKey(120, 34, 17), refractionCacheKey(120.2, 33.8, 17.4));
});

test('buildDisplacementMapPixels 生成圆角矩形边缘折射位移图', () => {
  const { data, width, height } = buildDisplacementMapPixels(40, 20, 10);
  assert.equal(width, 40);
  assert.equal(height, 20);
  assert.equal(data.length, 40 * 20 * 4);
  // 中心区域为中性位移（128）
  const centerIdx = (10 * 40 + 20) * 4;
  assert.equal(data[centerIdx], 128);
  assert.equal(data[centerIdx + 1], 128);
  assert.equal(data[centerIdx + 2], 128);
  assert.equal(data[centerIdx + 3], 255);
  // 顶部边缘产生向内侧的 Y 位移（G 通道 > 128，向画面内部采样）
  const topIdx = (0 * 40 + 20) * 4;
  assert.ok(data[topIdx + 1] > 128, `top edge G should bend inward, got ${data[topIdx + 1]}`);
  // 左边缘产生向内侧的 X 位移（R 通道 > 128）
  const leftIdx = (10 * 40 + 0) * 4;
  assert.ok(data[leftIdx] > 128, `left edge R should bend inward, got ${data[leftIdx]}`);
  // 不透明 alpha 全为 255
  for (let i = 3; i < data.length; i += 4) assert.equal(data[i], 255);
});
