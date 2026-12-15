'use strict';

/**
 * 日程展开与节次时间。
 *
 * 服务器线程的时区不可控（Node-RED 可能跑在 UTC），所以这里统一用
 * "中国墙钟"：把时间戳 +8h 之后用 UTC getter 读，日期运算也全走 UTC。
 * 这样无论容器时区是什么，"今天""周几""第几节"都正确。
 */

const DAY_MS = 86400000;
const CN_OFFSET_MINUTES = 8 * 60;
const SUMMER_OFFSET_MINUTES = 30;

const PERIOD_TIMES = ['08:00', '09:00', '10:10', '11:10', '14:00', '15:00', '16:10', '17:10', '19:10', '20:10', '21:10'];
const PERIOD_END_TIMES = ['08:50', '09:50', '11:00', '12:00', '14:50', '15:50', '17:00', '18:00', '20:00', '21:00', '22:00'];
const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const DEFAULT_SEMESTER_START = process.env.SEMESTER_START || '2026-09-14';

function p2(v) {
  return String(v).padStart(2, '0');
}

/** 把真实时间戳换成"中国墙钟"的 Date（只使用它的 UTC getter）。 */
function chinaNow(ms = Date.now()) {
  return new Date(ms + CN_OFFSET_MINUTES * 60000);
}

function parts(date) {
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function dateKey(date) {
  const p = parts(date);
  return p.y + '-' + p2(p.m) + '-' + p2(p.d);
}

function parseKey(key) {
  const [y, m, d] = String(key || '').split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(Date.UTC(y, m - 1, d));
}

function dayOnly(date) {
  const p = parts(date);
  return new Date(Date.UTC(p.y, p.m - 1, p.d));
}

function addDays(date, days) {
  return new Date(dayOnly(date).getTime() + days * DAY_MS);
}

/** 1=周一 … 7=周日（与课表 day 字段一致）。 */
function weekdayIndex(date) {
  const w = date.getUTCDay();
  return w === 0 ? 7 : w;
}

function startOfWeek(date) {
  return addDays(dayOnly(date), 1 - weekdayIndex(date));
}

function getWeekNumber(date, semesterStart = DEFAULT_SEMESTER_START) {
  const start = startOfWeek(parseKey(semesterStart) || new Date(semesterStart));
  return Math.floor((dayOnly(date) - start) / (7 * DAY_MS)) + 1;
}

function isSummer(date) {
  const p = parts(date);
  const key = p.m * 100 + p.d;
  return key >= 501 && key <= 930;
}

function shiftMinutes(hhmm, minutes) {
  const [h, m] = String(hhmm).split(':').map(Number);
  const total = h * 60 + m + minutes;
  return p2(Math.floor(total / 60) % 24) + ':' + p2(total % 60);
}

/** 当天 11 节课的开始/结束时间。 */
function periodTimes(date) {
  const summer = isSummer(date);
  const shift = (value, index) => (summer && index >= 4 ? shiftMinutes(value, SUMMER_OFFSET_MINUTES) : value);
  return {
    summer,
    start: PERIOD_TIMES.map(shift),
    end: PERIOD_END_TIMES.map(shift),
  };
}

function minutesOf(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isoAt(date, hhmm) {
  return dateKey(date) + 'T' + hhmm + ':00+08:00';
}

function eventDurationDays(event) {
  const start = parseKey(event.date);
  const end = parseKey(event.endDate || event.date);
  if (!start || !end) return 0;
  return Math.max(0, Math.round((dayOnly(end) - dayOnly(start)) / DAY_MS));
}

/** 某一天所在的那次重复的起始日；非重复事件就是事件开始日。 */
function latestOccurrenceStart(event, target) {
  const anchor = parseKey(event.date);
  if (!anchor) return null;
  const repeat = event.repeat || { type: 'none' };
  const day = dayOnly(target);

  if (repeat.type === 'weekly') {
    const weekdays = repeat.weekdays || [];
    if (!weekdays.length) return null;
    for (let offset = 0; offset < 7; offset += 1) {
      const candidate = addDays(day, -offset);
      if (weekdays.includes(weekdayIndex(candidate)) && candidate >= anchor) return candidate;
    }
    return null;
  }

  if (repeat.type === 'monthly') {
    const days = repeat.days || [];
    if (!days.length) return null;
    for (let offset = 0; offset < 31; offset += 1) {
      const candidate = addDays(day, -offset);
      if (days.includes(candidate.getUTCDate()) && candidate >= anchor) return candidate;
    }
    return null;
  }

  if (repeat.type === 'yearly') {
    const p = parts(anchor);
    for (let year = day.getUTCFullYear(); year >= p.y; year -= 1) {
      let candidate = new Date(Date.UTC(year, p.m - 1, p.d));
      if (candidate.getUTCMonth() !== p.m - 1) candidate = new Date(Date.UTC(year, p.m, 0));
      if (candidate <= day && candidate >= anchor) return candidate;
    }
    return null;
  }

  return day >= anchor ? anchor : null;
}

function occursOn(event, date) {
  const target = dayOnly(date);
  const start = latestOccurrenceStart(event, target);
  if (!start) return false;
  const end = addDays(start, eventDurationDays(event));
  return target >= start && target <= end;
}

/** 当天命中的个人日程（与 App 的 getUserEventsForDate 同语义）。 */
function eventsOnDate(events, date) {
  const target = dayOnly(date);
  const out = [];
  for (const event of events || []) {
    if (!occursOn(event, target)) continue;
    const startDate = latestOccurrenceStart(event, target);
    if (!startDate) continue;
    const endDate = addDays(startDate, eventDurationDays(event));
    const sameDay = startDate.getTime() === endDate.getTime();
    const isStart = startDate.getTime() === target.getTime();
    const isEnd = endDate.getTime() === target.getTime();
    const middleDay = !sameDay && !isStart && !isEnd;
    const allDay = Boolean(event.allDay) || middleDay;
    let start = allDay ? null : event.start || null;
    let end = allDay ? null : event.end || null;
    if (!allDay && !sameDay) {
      if (isStart) end = '23:59';
      else if (isEnd) start = '00:00';
      else {
        start = '00:00';
        end = '23:59';
      }
    }
    out.push({
      id: 'event:' + (event.id || out.length),
      kind: 'event',
      name: event.title || '未命名日程',
      place: event.location || '',
      type: event.type || 'other',
      allDay,
      start,
      end,
      startAt: start ? isoAt(target, start) : null,
      endAt: end ? isoAt(target, end) : null,
    });
  }
  return out;
}

/** 当天课表：只保留本周出现的安排。 */
function classesOnDate(classSchedule, date) {
  const week = getWeekNumber(date);
  if (week < 1) return [];
  const weekday = weekdayIndex(date);
  const { start, end } = periodTimes(date);
  const out = [];
  for (const course of classSchedule || []) {
    for (const arrangement of course.arrangements || []) {
      if (!(arrangement.week || []).includes(week)) continue;
      if (Number(arrangement.day) !== weekday) continue;
      const startIndex = Math.max(1, Number(arrangement.start) || 1) - 1;
      const endIndex = Math.max(startIndex, (Number(arrangement.end) || Number(arrangement.start) || 1) - 1);
      const startTime = start[Math.min(startIndex, start.length - 1)];
      const endTime = end[Math.min(endIndex, end.length - 1)];
      out.push({
        id: 'class:' + (course.id || course.name) + ':' + arrangement.start + '-' + arrangement.end + ':' + (arrangement.place || ''),
        kind: 'class',
        name: course.name || '未命名课程',
        place: arrangement.place || '',
        teacher: course.teacher || '',
        startSection: Number(arrangement.start) || 1,
        endSection: Number(arrangement.end) || Number(arrangement.start) || 1,
        startAt: isoAt(date, startTime),
        endAt: isoAt(date, endTime),
      });
    }
  }
  return out;
}

/** 当天时间轴：课程 + 个人日程，按开始时间排序（全天事件排最前）。 */
function buildDaySessions({ classSchedule, userSchedule }, date) {
  const classes = classesOnDate(classSchedule, date);
  const userEvents = eventsOnDate((userSchedule && userSchedule.events) || [], date);
  const all = classes.concat(userEvents);
  return all.sort((left, right) => {
    if (left.allDay && !right.allDay) return -1;
    if (right.allDay && !left.allDay) return 1;
    return String(left.startAt || '').localeCompare(String(right.startAt || ''));
  });
}

/** 下一节：第一个结束时间还没过的；following 是它的下一条。 */
function pickNext(sessions, now) {
  const nowMs = now.getTime();
  let nextIndex = -1;
  for (let i = 0; i < sessions.length; i += 1) {
    const session = sessions[i];
    if (session.allDay) continue;
    const endMs = Date.parse(session.endAt || session.startAt || '');
    if (Number.isFinite(endMs) && endMs > nowMs) {
      nextIndex = i;
      break;
    }
  }
  if (nextIndex < 0) return { next: null, following: null, index: -1 };
  const following = sessions.slice(nextIndex + 1).find((item) => !item.allDay) || null;
  return { next: sessions[nextIndex], following, index: nextIndex };
}

function minutesLeft(session, now) {
  if (!session || !session.startAt) return null;
  const target = Date.parse(session.startAt);
  if (!Number.isFinite(target)) return null;
  return Math.round((target - now.getTime()) / 60000);
}

module.exports = {
  DAY_MS,
  WEEKDAY_NAMES,
  DEFAULT_SEMESTER_START,
  chinaNow,
  dateKey,
  parseKey,
  addDays,
  weekdayIndex,
  startOfWeek,
  getWeekNumber,
  isSummer,
  periodTimes,
  minutesOf,
  buildDaySessions,
  classesOnDate,
  eventsOnDate,
  occursOn,
  pickNext,
  minutesLeft,
  isoAt,
};