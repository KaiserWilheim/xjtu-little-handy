import { SEMESTER_START } from '../config';

const WEEKDAY_LONG = {
  zh: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};

const WEEKDAY_SHORT = {
  zh: ['一', '二', '三', '四', '五', '六', '日'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};

// 与课表参考图一致的 10 个节次；后续应由服务器数据驱动。
export const PERIOD_TIMES = [
  '08:00',
  '09:00',
  '10:10',
  '11:10',
  '14:00',
  '15:00',
  '16:10',
  '17:10',
  '19:10',
  '20:10',
  '21:10',
];

export const PERIOD_END_TIMES = [
  '08:50',
  '09:50',
  '11:00',
  '12:00',
  '14:50',
  '15:50',
  '17:00',
  '18:00',
  '20:00',
  '21:00',
  '22:00',
];

// 学校夏季作息为每年 5 月 1 日至 9 月 30 日（首尾包含）。
// 只有下午/晚上第 5–11 节整体后移 30 分钟，上午不变。
export const SUMMER_START_MONTH = 5;
export const SUMMER_START_DAY = 1;
export const SUMMER_END_MONTH = 9;
export const SUMMER_END_DAY = 30;
export const SUMMER_OFFSET_MINUTES = 30;

// 旧代码里直接引用过中文标签；保留常量，同时提供多语言版本。
export const WEEKDAY_LABELS = WEEKDAY_SHORT.zh;

export function getWeekdayLabels(locale = 'zh') {
  return WEEKDAY_SHORT[locale] || WEEKDAY_SHORT.zh;
}

export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function toDateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseDateKey(key) {
  const [year, month, day] = String(key || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

export function formatDateHeader(date = new Date(), locale = 'zh') {
  // WEEKDAY_LONG 是“周一..周日”顺序，不能直接用 getDay()（周日=0）索引。
  const weekdayIndex = getWeekdayIndex(date) - 1;
  const labels = WEEKDAY_LONG[locale] || WEEKDAY_LONG.zh;
  const weekday = labels[weekdayIndex] || WEEKDAY_LONG.zh[weekdayIndex] || '';
  return `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${weekday}`;
}

export function formatMonthDay(date) {
  return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`;
}

export function startOfWeek(date = new Date()) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  const day = result.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + diff);
  return result;
}

export function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function getWeekDates(date = new Date()) {
  const monday = startOfWeek(date);
  return Array.from({ length: 7 }, (_, index) => {
    const current = new Date(monday);
    current.setDate(monday.getDate() + index);
    return current;
  });
}

/** 第 N 周的周一（1-based）；用于左右滑周时计算任意一周的日期。 */
export function getWeekStartDate(weekNumber, semesterStart = SEMESTER_START) {
  const firstMonday = startOfWeek(parseDateKey(semesterStart) || new Date(semesterStart));
  return addDays(firstMonday, (Math.max(1, weekNumber) - 1) * 7);
}

export function formatWeekRange(date = new Date()) {
  const dates = getWeekDates(date);
  return `${formatMonthDay(dates[0])} – ${formatMonthDay(dates[6])}`;
}

/** 返回 1..TOTAL_WEEKS；不在学期内时返回 0 或负数。 */
export function getWeekNumber(date = new Date(), semesterStart = SEMESTER_START) {
  const start = startOfWeek(parseDateKey(semesterStart) || new Date(semesterStart));
  const current = startOfWeek(date);
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const currentUtc = Date.UTC(current.getFullYear(), current.getMonth(), current.getDate());
  return Math.floor((currentUtc - startUtc) / (7 * 24 * 60 * 60 * 1000)) + 1;
}

export function getWeekdayIndex(date = new Date()) {
  return date.getDay() === 0 ? 7 : date.getDay();
}

export function timeToMinutes(value) {
  const [hours, minutes] = String(value || '0:0')
    .split(':')
    .map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

export function isSummerTime(date = new Date()) {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const afterStart = month > SUMMER_START_MONTH || (month === SUMMER_START_MONTH && day >= SUMMER_START_DAY);
  const beforeEnd = month < SUMMER_END_MONTH || (month === SUMMER_END_MONTH && day <= SUMMER_END_DAY);
  return afterStart && beforeEnd;
}

function addMinutes(value, minutes) {
  const total = timeToMinutes(value) + minutes;
  return `${pad2(Math.floor(total / 60) % 24)}:${pad2(total % 60)}`;
}

/** 返回某一天实际使用的 11 节开始/结束时间；夏季只调整第 5–11 节。 */
export function getPeriodSchedule(date = new Date()) {
  const summer = isSummerTime(date);
  const shift = (value, index) =>
    summer && index >= 4 ? addMinutes(value, SUMMER_OFFSET_MINUTES) : value;
  return {
    summer,
    start: PERIOD_TIMES.map(shift),
    end: PERIOD_END_TIMES.map(shift),
  };
}

export function getPeriodRange(startPeriod, endPeriod, date = new Date()) {
  const schedule = getPeriodSchedule(date);
  return {
    start: schedule.start[startPeriod - 1] || '--:--',
    end: schedule.end[endPeriod - 1] || '--:--',
  };
}

export function formatWeekRanges(weeks = []) {
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const ranges = [];
  let start = null;
  let previous = null;
  for (const week of sorted) {
    if (start === null) {
      start = week;
      previous = week;
      continue;
    }
    if (week === previous + 1) {
      previous = week;
      continue;
    }
    ranges.push(start === previous ? `${start}` : `${start}-${previous}`);
    start = week;
    previous = week;
  }
  if (start !== null) ranges.push(start === previous ? `${start}` : `${start}-${previous}`);
  return ranges.join(',');
}

export function formatWeeks(weeks = [], locale = 'zh') {
  const ranges = formatWeekRanges(weeks);
  if (!ranges) return '';
  return locale === 'en' ? `Weeks ${ranges}` : `第 ${ranges} 周`;
}

export function isSameDay(left, right) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}
