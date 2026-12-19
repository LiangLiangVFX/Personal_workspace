/* ==========================================================================
   右侧栏迷你日历：月视图网格 + 公历节日 / 活动日 + 春节系农历节日标记
   ========================================================================== */

import { CNY_TABLE } from '../shared/constants.js';
import { icon } from '../shared/svg-icons.js';

export const CALENDAR_EVENTS = {
  '01-01': [{ short: '元旦', name: '元旦' }],
  '02-14': [{ short: '情人', name: '情人节' }],
  '03-08': [{ short: '妇女', name: '妇女节' }],
  '03-12': [{ short: '植树', name: '植树节' }],
  '04-01': [{ short: '愚人', name: '愚人节' }],
  '04-22': [{ short: '地球', name: '世界地球日' }],
  '04-23': [{ short: '读书', name: '世界读书日' }],
  '05-01': [{ short: '劳动', name: '劳动节' }],
  '05-04': [{ short: '青年', name: '青年节' }],
  '06-01': [{ short: '儿童', name: '儿童节' }],
  '07-01': [{ short: '建党', name: '建党节' }],
  '08-01': [{ short: '建军', name: '建军节' }],
  '09-10': [{ short: '教师', name: '教师节' }],
  '10-01': [{ short: '国庆', name: '国庆节' }],
  '10-24': [{ short: '程序', name: '程序员节' }],
  '10-31': [{ short: '万圣', name: '万圣夜' }],
  '11-11': [{ short: '双11', name: '双十一' }],
  '12-04': [{ short: '宪法', name: '国家宪法日' }],
  '12-24': [{ short: '平安', name: '平安夜' }],
  '12-25': [{ short: '圣诞', name: '圣诞节' }],
  '12-31': [{ short: '跨年', name: '跨年夜' }]
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function toDateKey(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function addDaysKey(year, month, day, delta) {
  const d = new Date(year, month - 1, day + delta);
  return toDateKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** 基于 CNY_TABLE 推导春节 / 除夕 / 元宵日期（按公历日期索引） */
const LUNAR_EVENT_MAP = (() => {
  const map = new Map();
  const add = (key, ev) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(ev);
  };
  CNY_TABLE.forEach(item => {
    const [y, m, d] = item.date.slice(0, 10).split('-').map(Number);
    add(toDateKey(y, m, d), { short: '春节', name: '春节' });
    add(addDaysKey(y, m, d, -1), { short: '除夕', name: '除夕' });
    add(addDaysKey(y, m, d, 14), { short: '元宵', name: '元宵节' });
  });
  return map;
})();

export function getEventsForDate(year, month, day) {
  const solarKey = `${pad2(month)}-${pad2(day)}`;
  const out = [...(CALENDAR_EVENTS[solarKey] || [])];
  const lunar = LUNAR_EVENT_MAP.get(toDateKey(year, month, day));
  if (lunar) {
    lunar.forEach(ev => {
      if (!out.some(e => e.name === ev.name)) out.push(ev);
    });
  }
  return out;
}

export function getMonthCalendar(year, month, todayDate = new Date()) {
  const first = new Date(year, month - 1, 1);
  const startWeekday = first.getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;
  const todayKey = toDateKey(todayDate.getFullYear(), todayDate.getMonth() + 1, todayDate.getDate());
  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, month - 1, 1 + i - startWeekday);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const key = toDateKey(y, m, day);
    cells.push({
      key,
      year: y,
      month: m,
      day,
      inMonth: y === year && m === month,
      weekday: d.getDay(),
      isWeekend: d.getDay() === 0 || d.getDay() === 6,
      isToday: key === todayKey,
      events: getEventsForDate(y, m, day)
    });
  }
  return { year, month, title: `${year}年${month}月`, cells };
}

let viewYear = 0;
let viewMonth = 0;
let selectedKey = '';
let calendarBound = false;

function keyOfDate(d) {
  return toDateKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export function renderCalendar() {
  const grid = document.getElementById('calendarGrid');
  if (!grid) return;
  const titleEl = document.getElementById('calendarTitle');
  const detailEl = document.getElementById('calendarDetail');
  const cal = getMonthCalendar(viewYear, viewMonth, new Date());
  if (titleEl) titleEl.textContent = cal.title;

  grid.innerHTML = cal.cells.map(cell => {
    const ev = cell.events[0];
    const cls = [
      'cal-day',
      cell.inMonth ? '' : 'cal-day-out',
      cell.isWeekend ? 'cal-day-weekend' : '',
      cell.isToday ? 'cal-day-today' : '',
      cell.key === selectedKey ? 'cal-day-selected' : ''
    ].filter(Boolean).join(' ');
    const label = ev ? `${cell.month}月${cell.day}日 ${cell.events.map(e => e.name).join(' / ')}` : `${cell.month}月${cell.day}日`;
    return `
      <button type="button" class="${cls}" data-cal-date="${cell.key}" title="${label}">
        <span class="cal-day-num">${cell.day}</span>
        <span class="cal-event">${ev ? ev.short : ''}</span>
      </button>
    `;
  }).join('');

  if (detailEl) {
    const selected = cal.cells.find(c => c.key === selectedKey);
    if (selected) {
      const names = selected.events.map(e => e.name).join(' / ');
      detailEl.innerHTML = `<span class="ico theme-text">${icon('calendar')}</span><span class="truncate">${selected.month}月${selected.day}日${selected.isToday ? '（今天）' : ''}${names ? ' · ' + names : ' · 暂无节日活动'}</span>`;
    } else {
      detailEl.textContent = '';
    }
  }
}

function shiftMonth(delta) {
  const d = new Date(viewYear, viewMonth - 1 + delta, 1);
  viewYear = d.getFullYear();
  viewMonth = d.getMonth() + 1;
  renderCalendar();
}

export function initCalendar() {
  const grid = document.getElementById('calendarGrid');
  if (!grid) return;
  const now = new Date();
  viewYear = now.getFullYear();
  viewMonth = now.getMonth() + 1;
  selectedKey = keyOfDate(now);
  if (!calendarBound) {
    calendarBound = true;
    document.getElementById('calendarPrevBtn')?.addEventListener('click', () => shiftMonth(-1));
    document.getElementById('calendarNextBtn')?.addEventListener('click', () => shiftMonth(1));
    document.getElementById('calendarTodayBtn')?.addEventListener('click', () => {
      const today = new Date();
      viewYear = today.getFullYear();
      viewMonth = today.getMonth() + 1;
      selectedKey = keyOfDate(today);
      renderCalendar();
    });
    grid.addEventListener('click', e => {
      const btn = e.target.closest('[data-cal-date]');
      if (!btn) return;
      selectedKey = btn.getAttribute('data-cal-date');
      renderCalendar();
    });
  }
  renderCalendar();
}
