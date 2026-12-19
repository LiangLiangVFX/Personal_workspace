/* ==========================================================================
   右侧栏日历（月视图 + 节日/活动标注 + 上下月切换）
   - 零依赖、纯本地计算：公历固定节日 + 春节/除夕/元宵 + 清明 + 母亲节/父亲节/感恩节
   - 纯函数 buildMonthCells / getFestivalLabel 可供单测
   - 布局采用开源日历（Vanilla Calendar Pro / Pikaday）通行的 7 列等宽网格 + 固定 6 行方案，
     不引入第三方运行时依赖以守住零依赖红线
   ========================================================================== */

import { CNY_TABLE } from '../shared/constants.js';
import { escapeHtml } from '../shared/url-utils.js';

const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

const FIXED_FESTIVALS = {
  '01-01': '元旦',
  '02-14': '情人',
  '03-08': '妇女',
  '03-12': '植树',
  '04-01': '愚人',
  '04-22': '地球',
  '04-23': '读书',
  '05-01': '劳动',
  '05-04': '青年',
  '06-01': '儿童',
  '07-01': '建党',
  '08-01': '建军',
  '09-10': '教师',
  '10-01': '国庆',
  '10-24': '程序',
  '10-31': '万圣',
  '11-11': '双11',
  '12-04': '宪法',
  '12-24': '平安',
  '12-25': '圣诞',
  '12-31': '跨年'
};

const QINGMING_BY_YEAR = {
  2025: '04-04',
  2026: '04-05',
  2027: '04-05',
  2028: '04-04',
  2029: '04-04',
  2030: '04-05',
  2031: '04-05',
  2032: '04-04'
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toDateKey(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const LUNAR_FESTIVAL_MAP = (() => {
  const map = new Map();
  const add = (dateStr, label) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return;
    map.set(`${y}-${pad2(m)}-${pad2(d)}`, label);
  };
  const cnyDates = [];
  CNY_TABLE.forEach((item, idx) => {
    if (idx === 0 && item.prevDate) cnyDates.push(item.prevDate.slice(0, 10));
    cnyDates.push(item.date.slice(0, 10));
  });
  cnyDates.forEach(str => {
    const [y, m, d] = str.split('-').map(Number);
    const base = new Date(y, m - 1, d);
    const fmt = dt => `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    add(fmt(base), '春节');
    add(fmt(new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1)), '除夕');
    add(fmt(new Date(base.getFullYear(), base.getMonth(), base.getDate() + 14)), '元宵');
  });
  return map;
})();

function nthWeekdayOfMonth(year, monthIndex, weekday, nth) {
  const first = new Date(year, monthIndex, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  return 1 + offset + (nth - 1) * 7;
}

/** 获取指定公历日期的节日/活动标签（无则返回空字符串） */
export function getFestivalLabel(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const key = `${pad2(m)}-${pad2(d)}`;
  const full = `${y}-${key}`;
  if (LUNAR_FESTIVAL_MAP.has(full)) return LUNAR_FESTIVAL_MAP.get(full);
  if (QINGMING_BY_YEAR[y] === key) return '清明';
  if (FIXED_FESTIVALS[key]) return FIXED_FESTIVALS[key];
  // 母亲节：5 月第二个星期日
  if (m === 5 && d === nthWeekdayOfMonth(y, 4, 0, 2)) return '母亲';
  // 父亲节：6 月第三个星期日
  if (m === 6 && d === nthWeekdayOfMonth(y, 5, 0, 3)) return '父亲';
  // 感恩节：11 月第四个星期四
  if (m === 11 && d === nthWeekdayOfMonth(y, 10, 4, 4)) return '感恩';
  return '';
}

/** 生成某月 42 个日历格（周一开头，固定 6 行避免高度跳动） */
export function buildMonthCells(year, monthIndex) {
  const first = new Date(year, monthIndex, 1);
  const offset = (first.getDay() + 6) % 7;
  const today = new Date();
  const todayKey = toDateKey(today);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(year, monthIndex, 1 - offset + i);
    const key = toDateKey(d);
    cells.push({
      date: d,
      key,
      day: d.getDate(),
      inMonth: d.getMonth() === monthIndex,
      isToday: key === todayKey,
      isWeekend: d.getDay() === 0 || d.getDay() === 6,
      festival: getFestivalLabel(d)
    });
  }
  return cells;
}

function findNextFestival(fromDate) {
  const start = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  for (let i = 0; i <= 60; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const label = getFestivalLabel(d);
    if (label) return { label, date: d, days: i };
  }
  return null;
}

let viewYear = 0;
let viewMonth = 0;
let calendarBound = false;

export function renderCalendar() {
  const grid = document.getElementById('calendarGrid');
  const titleEl = document.getElementById('calTitle');
  const hintEl = document.getElementById('calendarHint');
  if (!grid) return;
  const today = new Date();
  if (!viewYear) {
    viewYear = today.getFullYear();
    viewMonth = today.getMonth();
  }
  if (titleEl) titleEl.textContent = `${viewYear}年${viewMonth + 1}月`;
  const cells = buildMonthCells(viewYear, viewMonth);
  grid.innerHTML = cells.map(cell => {
    const cls = [
      'cal-cell',
      cell.inMonth ? '' : 'cal-cell-outside',
      cell.isToday ? 'cal-cell-today' : '',
      cell.festival ? 'cal-cell-festival' : '',
      cell.isWeekend ? 'cal-cell-weekend' : ''
    ].filter(Boolean).join(' ');
    const label = `${cell.date.getMonth() + 1}月${cell.day}日${cell.festival ? ' ' + cell.festival : ''}`;
    return `<button type="button" class="${cls}" data-cal-date="${cell.key}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
      <span class="cal-day">${cell.day}</span>
      ${cell.festival ? `<span class="cal-festival">${escapeHtml(cell.festival)}</span>` : ''}
    </button>`;
  }).join('');
  if (hintEl) {
    const todayLabel = getFestivalLabel(today);
    const next = findNextFestival(today);
    if (todayLabel) {
      hintEl.textContent = `今天：${todayLabel}`;
    } else if (next) {
      const md = `${pad2(next.date.getMonth() + 1)}.${pad2(next.date.getDate())}`;
      hintEl.textContent = next.days === 1
        ? `明天：${next.label}（${md}）`
        : `下一个节日：${next.label} ${md}（${next.days}天后）`;
    } else {
      hintEl.textContent = '';
    }
  }
}

export function initCalendar() {
  if (calendarBound || typeof document === 'undefined') return;
  const grid = document.getElementById('calendarGrid');
  if (!grid) return;
  calendarBound = true;
  const today = new Date();
  viewYear = today.getFullYear();
  viewMonth = today.getMonth();
  const weekdays = document.getElementById('calendarWeekdays');
  if (weekdays) {
    weekdays.innerHTML = WEEKDAY_LABELS.map(w => `<span class="cal-weekday">${w}</span>`).join('');
  }
  document.getElementById('calPrevBtn')?.addEventListener('click', () => {
    viewMonth -= 1;
    if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
    renderCalendar();
  });
  document.getElementById('calNextBtn')?.addEventListener('click', () => {
    viewMonth += 1;
    if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
    renderCalendar();
  });
  document.getElementById('calTodayBtn')?.addEventListener('click', () => {
    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth();
    renderCalendar();
  });
  grid.addEventListener('click', e => {
    const cell = e.target.closest('[data-cal-date]');
    if (!cell) return;
    const key = cell.getAttribute('data-cal-date');
    const [y, m, d] = key.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const label = getFestivalLabel(date);
    const hintEl = document.getElementById('calendarHint');
    if (hintEl) hintEl.textContent = `${m}月${d}日${label ? ' · ' + label : ''}`;
  });
  renderCalendar();
}
