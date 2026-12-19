import test from 'node:test';
import assert from 'node:assert/strict';
import { getFestivalLabel, buildMonthCells, getLunarDate, resolveCalendarRollover } from '../js/app/calendar.js';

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

test('原生 Intl 农历动态计算：覆盖 2026、2035 跨十年除夕/春节/元宵/端午/中秋/重阳/腊八', () => {
  // 2026 马年
  assert.equal(getFestivalLabel(new Date(2026, 1, 16)), '除夕');
  assert.equal(getFestivalLabel(new Date(2026, 1, 17)), '春节');
  assert.equal(getFestivalLabel(new Date(2026, 2, 3)), '元宵');
  assert.equal(getFestivalLabel(new Date(2026, 5, 19)), '端午');
  assert.equal(getFestivalLabel(new Date(2026, 8, 25)), '中秋');
  assert.equal(getFestivalLabel(new Date(2026, 9, 18)), '重阳');
  assert.equal(getFestivalLabel(new Date(2027, 0, 15)), '腊八');
  // 2035 乙卯兔年（突破 CNY_TABLE 2032 上限，由 Intl 动态计算）
  assert.equal(getFestivalLabel(new Date(2035, 1, 7)), '除夕');
  assert.equal(getFestivalLabel(new Date(2035, 1, 8)), '春节');
  assert.equal(getFestivalLabel(new Date(2035, 1, 22)), '元宵');
  assert.equal(getFestivalLabel(new Date(2035, 5, 10)), '端午');
  assert.equal(getFestivalLabel(new Date(2035, 8, 16)), '中秋');
});

test('农历闰月边界：闰月不误标节日，端午仅在五月初五', () => {
  const leap = getLunarDate(new Date(2025, 6, 25)); // 2025 闰六月初一
  assert.equal(leap.isLeap, true);
  assert.equal(leap.month, 6);
  assert.equal(leap.day, 1);
  assert.equal(getFestivalLabel(new Date(2025, 6, 25)), '');
  assert.equal(getFestivalLabel(new Date(2025, 6, 29)), '', '闰六月初五不得误判为端午');
  assert.equal(getFestivalLabel(new Date(2025, 4, 31)), '端午');
});

test('resolveCalendarRollover 跨午夜：停留在昨天月份则跟进，手动浏览其他月份则保持', () => {
  const nextDay = new Date(2027, 0, 1, 0, 0, 5);
  const follow = resolveCalendarRollover('2026-12-31', 2026, 11, nextDay);
  assert.deepEqual(follow, { changed: true, viewYear: 2027, viewMonth: 0, follow: true });

  const keep = resolveCalendarRollover('2026-12-31', 2026, 9, nextDay);
  assert.deepEqual(keep, { changed: true, viewYear: 2026, viewMonth: 9, follow: false });

  const sameDay = resolveCalendarRollover('2027-01-01', 2027, 0, nextDay);
  assert.equal(sameDay.changed, false);
});
