import test from 'node:test';
import assert from 'node:assert/strict';
import { getFestivalLabel, buildMonthCells } from '../js/app/calendar.js';

test('getFestivalLabel 识别公历固定节日与农历春节/除夕/元宵', () => {
  assert.equal(getFestivalLabel(new Date(2027, 0, 1)), '元旦');
  assert.equal(getFestivalLabel(new Date(2026, 9, 1)), '国庆');
  assert.equal(getFestivalLabel(new Date(2026, 11, 25)), '圣诞');
  assert.equal(getFestivalLabel(new Date(2027, 1, 6)), '春节');
  assert.equal(getFestivalLabel(new Date(2027, 1, 5)), '除夕');
  assert.equal(getFestivalLabel(new Date(2027, 1, 20)), '元宵');
  assert.equal(getFestivalLabel(new Date(2026, 3, 5)), '清明');
  assert.equal(getFestivalLabel(new Date(2026, 4, 10)), '母亲');
  assert.equal(getFestivalLabel(new Date(2026, 5, 21)), '父亲');
  assert.equal(getFestivalLabel(new Date(2026, 10, 26)), '感恩');
  assert.equal(getFestivalLabel(new Date(2026, 9, 24)), '程序');
  assert.equal(getFestivalLabel(new Date(2026, 11, 31)), '跨年');
  assert.equal(getFestivalLabel(new Date(2026, 11, 19)), '');
});

test('buildMonthCells 固定 42 格、周一开头并带当月/今日/节日标记', () => {
  const cells = buildMonthCells(2026, 11);
  assert.equal(cells.length, 42);
  // 2026-12-01 是周二，因此首格为周一 11-30（上个月）
  assert.equal(cells[0].date.getDay(), 1);
  assert.equal(cells[0].inMonth, false);
  const dec1 = cells.find(c => c.key === '2026-12-01');
  assert.equal(dec1.day, 1);
  assert.equal(dec1.inMonth, true);
  assert.equal(cells.find(c => c.key === '2026-12-25').festival, '圣诞');
  assert.equal(cells.find(c => c.key === '2026-12-24').festival, '平安');
  // 6 行固定，即使月份需要 5 行也补齐 42 格
  assert.equal(cells.filter(c => c.inMonth).length, 31);
});
