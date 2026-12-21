/* ==========================================================================
   右侧栏日历（月视图 + 节日/活动标注 + 上下月切换）
   - 零依赖、纯本地计算：公历固定节日 + Intl 原生农历节日 + 清明 + 母亲节/父亲节/感恩节
   - 纯函数 buildMonthCells / getFestivalLabel / getLunarDate / resolveCalendarRollover 可供单测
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

const LUNAR_MONTH_NUM = {
  正月: 1, 一月: 1, 二月: 2, 三月: 3, 四月: 4, 五月: 5, 六月: 6,
  七月: 7, 八月: 8, 九月: 9, 十月: 10, 冬月: 11, 十一月: 11, 腊月: 12, 十二月: 12
};
const LUNAR_DAY_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
let lunarDateFormatter = null;

function getLunarDateFormatter() {
  if (lunarDateFormatter) return lunarDateFormatter;
  try {
    lunarDateFormatter = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      timeZone: 'Asia/Shanghai',
      month: 'long',
      day: 'numeric'
    });
  } catch {
    lunarDateFormatter = null;
  }
  return lunarDateFormatter;
}

/** 将目标公历年月日固定为东八区正午（CST 12:00 = UTC 04:00），消除跨时区与夏令时偏差 */
function toCstNoon(year, monthIndex, day) {
  return new Date(Date.UTC(year, monthIndex, day, 4, 0, 0));
}

function parseLunarDay(raw) {
  const s = String(raw || '').trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (!s) return 0;
  if (s === '十') return 10;
  if (s.startsWith('十')) return 10 + (LUNAR_DAY_NUM[s[1]] || 0);
  if (s.endsWith('十')) return (LUNAR_DAY_NUM[s[0]] || 0) * 10;
  if (s.includes('十')) {
    const [a, b] = s.split('十');
    return (LUNAR_DAY_NUM[a] || 0) * 10 + (LUNAR_DAY_NUM[b] || 0);
  }
  return LUNAR_DAY_NUM[s] || 0;
}

/** 使用浏览器原生 Intl 中国农历历法按目标公历年月日（东八区正午）动态计算农历月日 */
export function getLunarDateForYMD(year, month, day) {
  const fmt = getLunarDateFormatter();
  if (!fmt || !Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  try {
    const target = new Date(Date.UTC(year, month - 1, day, 4, 0, 0));
    const parts = fmt.formatToParts(target);
    const monthRaw = parts.find(p => p.type === 'month')?.value || '';
    const dayRaw = parts.find(p => p.type === 'day')?.value || '';
    const isLeap = monthRaw.includes('闰');
    const monthNum = LUNAR_MONTH_NUM[monthRaw.replace(/^闰/, '')] || 0;
    const dayNum = parseLunarDay(dayRaw);
    if (!monthNum || !dayNum) return null;
    return { month: monthNum, day: dayNum, isLeap, monthName: monthRaw };
  } catch {
    return null;
  }
}

/** 使用浏览器原生 Intl 中国农历历法动态计算农历月日（零依赖，闰月单独标记） */
export function getLunarDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  return getLunarDateForYMD(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

// 既有 CNY_TABLE 作为 2026–2032 权威校准（部分 ICU 版本对 2027 春节存在 1 天误差），
// 表外年份全部由原生 Intl 动态计算，不再受 2032 上限限制
const CNY_TABLE_LUNAR_MAP = (() => {
  const map = new Map();
  const cnyDates = [];
  CNY_TABLE.forEach((item, idx) => {
    if (idx === 0 && item.prevDate) cnyDates.push(item.prevDate.slice(0, 10));
    cnyDates.push(item.date.slice(0, 10));
  });
  cnyDates.forEach(str => {
    const [y, m, d] = str.split('-').map(Number);
    if (!y || !m || !d) return;
    const base = toCstNoon(y, m - 1, d);
    const fmt = dt => {
      const cst = new Date(dt.getTime() + 8 * 3600 * 1000);
      return `${cst.getUTCFullYear()}-${pad2(cst.getUTCMonth() + 1)}-${pad2(cst.getUTCDate())}`;
    };
    map.set(fmt(base), '春节');
    map.set(fmt(new Date(base.getTime() - 86400 * 1000)), '除夕');
    map.set(fmt(new Date(base.getTime() + 14 * 86400 * 1000)), '元宵');
  });
  return map;
})();

function getLunarFestivalLabel(date) {
  const tableLabel = CNY_TABLE_LUNAR_MAP.get(toDateKey(date));
  if (tableLabel) return tableLabel;
  const lunar = getLunarDate(date);
  if (!lunar || lunar.isLeap) return '';
  const { month, day } = lunar;
  if (month === 1 && day === 1) return '春节';
  if (month === 1 && day === 15) return '元宵';
  if (month === 5 && day === 5) return '端午';
  if (month === 8 && day === 15) return '中秋';
  if (month === 9 && day === 9) return '重阳';
  if (month === 12 && day === 8) return '腊八';
  // 除夕：判断「明天是正月初一」，精确兼容 29/30 天腊月
  const tomorrow = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  const nextLunar = getLunarDate(tomorrow);
  if (nextLunar && !nextLunar.isLeap && nextLunar.month === 1 && nextLunar.day === 1) return '除夕';
  return '';
}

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
  const lunarLabel = getLunarFestivalLabel(date);
  if (lunarLabel) return lunarLabel;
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
let lastRenderedDateKey = '';

/**
 * 计算跨午夜后的日历视图状态（纯函数）：
 * - 若用户正停留在「昨天的月份」，平滑跟进到今天的月份
 * - 若用户手动浏览其他年份/月份，保持当前视图，仅由重绘更新高亮与提示
 */
export function resolveCalendarRollover(prevDateKey, curYear, curMonth, now = new Date()) {
  const todayKey = toDateKey(now);
  if (!prevDateKey || prevDateKey === todayKey) {
    return { changed: false, viewYear: curYear, viewMonth: curMonth, follow: false };
  }
  const [py, pm] = prevDateKey.split('-').map(Number);
  const wasViewingPrevMonth = curYear === py && curMonth === pm - 1;
  if (wasViewingPrevMonth) {
    return { changed: true, viewYear: now.getFullYear(), viewMonth: now.getMonth(), follow: true };
  }
  return { changed: true, viewYear: curYear, viewMonth: curMonth, follow: false };
}

/** 1 秒时钟 tick / 页面恢复可见时调用：O(1) 字符串比对跨午夜并刷新日历 */
export function checkCalendarDateRollover(now = new Date()) {
  if (!lastRenderedDateKey) return false;
  const result = resolveCalendarRollover(lastRenderedDateKey, viewYear, viewMonth, now);
  if (!result.changed) return false;
  if (result.follow) {
    viewYear = result.viewYear;
    viewMonth = result.viewMonth;
  }
  lastRenderedDateKey = toDateKey(now);
  renderCalendar();
  return true;
}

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
  lastRenderedDateKey = toDateKey(today);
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
