import test from 'node:test';
import assert from 'node:assert/strict';

const { getMonthCalendar, getEventsForDate, toDateKey } = await import('../js/app/calendar.js');

test('getEventsForDate 返回公历节日与活动日', () => {
  assert.deepEqual(getEventsForDate(2026, 12, 24).map(e => e.name), ['平安夜']);
  assert.deepEqual(getEventsForDate(2026, 12, 25).map(e => e.name), ['圣诞节']);
  assert.deepEqual(getEventsForDate(2026, 12, 31).map(e => e.name), ['跨年夜']);
  assert.deepEqual(getEventsForDate(2026, 10, 24).map(e => e.name), ['程序员节']);
  assert.deepEqual(getEventsForDate(2026, 12, 19), []);
});

test('getEventsForDate 由 CNY_TABLE 推导春节 / 除夕 / 元宵', () => {
  assert.ok(getEventsForDate(2027, 2, 6).some(e => e.name === '春节'));
  assert.ok(getEventsForDate(2027, 2, 5).some(e => e.name === '除夕'));
  assert.ok(getEventsForDate(2027, 2, 20).some(e => e.name === '元宵节'));
});

test('getMonthCalendar 生成周日起始的完整月历网格并标记今天/周末/事件', () => {
  const today = new Date(2026, 11, 18);
  const cal = getMonthCalendar(2026, 12, today);
  assert.equal(cal.title, '2026年12月');
  assert.equal(cal.cells.length % 7, 0);
  assert.equal(cal.cells[0].weekday, 0, '首列应为周日');
  const inMonth = cal.cells.filter(c => c.inMonth);
  assert.equal(inMonth.length, 31);
  const todayCell = cal.cells.find(c => c.isToday);
  assert.equal(todayCell.day, 18);
  const christmas = cal.cells.find(c => c.key === '2026-12-25');
  assert.equal(christmas.isWeekend, false);
  assert.ok(christmas.events.some(e => e.name === '圣诞节'));
  const sunday = cal.cells.find(c => c.weekday === 0);
  assert.equal(sunday.isWeekend, true);
  assert.equal(toDateKey(2026, 1, 5), '2026-01-05');
});
