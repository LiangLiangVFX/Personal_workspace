import test from 'node:test';
import assert from 'node:assert/strict';

import { Spring, clamp, prefersReducedMotion } from '../js/app/liquid-glass.js';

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
