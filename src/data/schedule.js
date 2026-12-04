import { useSyncExternalStore } from 'react';

import classScheduleJson from '../../data/classSchedule.json';
import modScheduleJson from '../../data/modSchedule.json';
import userScheduleJson from '../../data/userShecdule.json';

import {
  PERIOD_TIMES,
  addDays,
  formatWeekRanges,
  getPeriodRange,
  getWeekNumber,
  getWeekdayIndex,
  isSameDay,
  parseDateKey,
  toDateKey,
  timeToMinutes,
} from '../utils/date';
import { DEFAULT_EVENT_TYPE, getEventType } from './eventTypes';

// The real data lives in JSON so the same files can later be replaced by
// Node-RED responses without touching the screens.
export const CLASS_SCHEDULE = classScheduleJson;
export const MOD_SCHEDULE = modScheduleJson;
export const USER_SCHEDULE = userScheduleJson;

export const DEMO_POWER = {
  isLow: true,
  daysLeft: 5,
  balance: 12.6,
};

export const DEMO_PROFILE = {
  name: '羽生萌萌香',
  studentId: '2241314639',
};

// The bundle fetched from Node-RED replaces the JSON above at runtime.
// Screens subscribe to this store so all tabs refresh after one fetch.
let runtimeBundle = null;
let runtimeModSchedule = null;
let runtimeUserSchedule = null;
let runtimeConflicts = [];
let scheduleRevision = 0;
const scheduleListeners = new Set();

function notifyScheduleChange() {
  scheduleRevision += 1;
  scheduleListeners.forEach((listener) => listener());
}

export function setScheduleBundle(bundle) {
  if (!bundle || !Array.isArray(bundle.classSchedule)) return;
  runtimeBundle = {
    classSchedule: bundle.classSchedule,
    modSchedule: bundle.modSchedule || MOD_SCHEDULE,
    userSchedule: bundle.userSchedule || USER_SCHEDULE,
    sourceHash: bundle.sourceHash || null,
    officialUpdatedAt: bundle.officialUpdatedAt || null,
  };
  runtimeModSchedule = runtimeBundle.modSchedule;
  runtimeUserSchedule = runtimeBundle.userSchedule;
  runtimeConflicts = Array.isArray(bundle.conflicts) ? bundle.conflicts : [];
  notifyScheduleChange();
}

export function clearScheduleBundle() {
  runtimeBundle = null;
  runtimeModSchedule = null;
  runtimeUserSchedule = null;
  runtimeConflicts = [];
  notifyScheduleChange();
}

export function getScheduleRevision() {
  return scheduleRevision;
}

export function subscribeSchedule(listener) {
  scheduleListeners.add(listener);
  return () => scheduleListeners.delete(listener);
}

export function useScheduleRevision() {
  return useSyncExternalStore(subscribeSchedule, getScheduleRevision, () => 0);
}

export function getRuntimeClassSchedule() {
  return runtimeBundle?.classSchedule || CLASS_SCHEDULE;
}

export function getRuntimeModSchedule() {
  return runtimeModSchedule || runtimeBundle?.modSchedule || MOD_SCHEDULE;
}

export function setRuntimeModSchedule(next) {
  runtimeModSchedule = next;
  if (runtimeBundle) runtimeBundle.modSchedule = next;
  notifyScheduleChange();
}

export function getScheduleConflicts() {
  return runtimeConflicts;
}

/**
 * 用户对某个冲突作出选择后，更新本地三份数据中的 modSchedule。
 * useOfficial=true 会删除对应修改；false 会把 baseHash 对齐到官方当前版本。
 */
export function resolveScheduleConflict(conflictId, useOfficial) {
  const conflict = runtimeConflicts.find((item) => item.id === conflictId);
  if (!conflict) return null;
  const current = clone(getRuntimeModSchedule());
  const changes = (current.changes || [])
    .map((change, index) => ({ change, index }))
    .filter(({ change, index }) => {
      if (useOfficial) return !(change.id === conflict.id || index === conflict.index);
      return true;
    })
    .map(({ change, index }) => {
      if (useOfficial || !(change.id === conflict.id || index === conflict.index)) {
        return change;
      }
      return {
        ...change,
        baseHash: conflict.currentHash,
        resolvedAt: new Date().toISOString(),
      };
    });
  const next = {
    ...current,
    version: Number(current.version) || 1,
    updatedAt: new Date().toISOString(),
    changes,
  };
  runtimeModSchedule = next;
  if (runtimeBundle) runtimeBundle.modSchedule = next;
  runtimeConflicts = runtimeConflicts.filter((item) => item.id !== conflictId);
  notifyScheduleChange();
  return next;
}

export function getRuntimeUserSchedule() {
  return runtimeUserSchedule || runtimeBundle?.userSchedule || USER_SCHEDULE;
}

export function setRuntimeUserSchedule(next) {
  runtimeUserSchedule = next;
  if (runtimeBundle) runtimeBundle.userSchedule = next;
  notifyScheduleChange();
}

export function getUserEventList() {
  return [...(getRuntimeUserSchedule().events || [])];
}

export function upsertUserEvent(event) {
  const current = clone(getRuntimeUserSchedule());
  const events = Array.isArray(current.events) ? current.events : [];
  const index = events.findIndex((item) => item.id === event.id);
  if (index >= 0) {
    events[index] = clone(event);
  } else {
    events.push(clone(event));
  }
  const next = {
    ...current,
    version: Number(current.version) || 1,
    updatedAt: new Date().toISOString(),
    events,
  };
  setRuntimeUserSchedule(next);
  return next;
}

export function deleteUserEvent(eventId) {
  const current = clone(getRuntimeUserSchedule());
  const next = {
    ...current,
    version: Number(current.version) || 1,
    updatedAt: new Date().toISOString(),
    events: (current.events || []).filter((item) => item.id !== eventId),
  };
  setRuntimeUserSchedule(next);
  return next;
}

const COURSE_COLORS = [
  '#2F6BFF',
  '#7C5CFF',
  '#D6409F',
  '#0E9F6E',
  '#F08C00',
  '#E5484D',
  '#12B886',
  '#4C6EF5',
];

export const PERSONAL_COLOR = '#D6409F';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function getCourseColor(courseCode = '') {
  let hash = 0;
  for (let index = 0; index < courseCode.length; index += 1) {
    hash = (hash * 31 + courseCode.charCodeAt(index)) % 100000;
  }
  return COURSE_COLORS[hash % COURSE_COLORS.length];
}

function sessionMatches(session, match = {}) {
  return Object.entries(match).every(([key, expected]) => {
    if (key === 'week') {
      const weeks = Array.isArray(expected) ? expected : [expected];
      return weeks.every((week) => Array.isArray(session.week) && session.week.includes(week));
    }
    return session[key] === expected;
  });
}

/**
 * 应用“自己对官方课表的修改”。
 * 修改顺序有先后；删除/更新按 courseCode + match 定位。
 */
export function applyModifications(
  courses = getRuntimeClassSchedule(),
  changes = getRuntimeModSchedule().changes || [],
) {
  const result = clone(courses);
  for (const change of changes) {
    if (!change || !change.type) continue;

    if (change.type === 'add' && change.course) {
      result.push(clone(change.course));
      continue;
    }

    const courseIndex = result.findIndex((course) => course.id === change.courseCode);
    if (courseIndex < 0) continue;
    const course = result[courseIndex];

    if (
      change.type === 'add' &&
      change.target === 'session' &&
      change.session &&
      Array.isArray(course.arrangements)
    ) {
      course.arrangements.push(clone(change.session));
      continue;
    }

    if (change.target === 'course') {
      if (change.type === 'delete') {
        result.splice(courseIndex, 1);
      } else if (change.type === 'update') {
        Object.assign(course, clone(change.patch || {}));
      }
      continue;
    }

    if (change.target === 'session' && Array.isArray(course.arrangements)) {
      if (change.type === 'delete') {
        course.arrangements = course.arrangements.filter((session) => !sessionMatches(session, change.match));
      } else if (change.type === 'update') {
        course.arrangements = course.arrangements.map((session) =>
          sessionMatches(session, change.match)
            ? Object.assign({}, session, clone(change.patch || {}))
            : session,
        );
      }
    }
  }
  return result;
}

export function getCourses() {
  return applyModifications(getRuntimeClassSchedule(), getRuntimeModSchedule().changes || []);
}

function toCourseEntry(course, session) {
  const { start, end } = getPeriodRange(session.start, session.end);
  return {
    id: `${course.id}-${session.day}-${session.start}-${session.end}-${session.place}`,
    courseCode: course.id,
    title: course.name,
    teacher: course.teacher,
    day: session.day,
    startPeriod: session.start,
    endPeriod: session.end,
    location: session.place,
    weeks: session.week,
    start,
    end,
    color: getCourseColor(course.id),
    source: 'class',
    allDay: false,
    note: session.note || '',
  };
}

export function getWeekCourses(weekNumber) {
  if (!Number.isInteger(weekNumber) || weekNumber < 1) return [];
  const courses = getCourses();
  const entries = [];
  for (const course of courses) {
    for (const session of course.arrangements || []) {
      if ((session.week || []).includes(weekNumber)) {
        entries.push(toCourseEntry(course, session));
      }
    }
  }
  return entries.sort(
    (left, right) =>
      left.day - right.day ||
      left.startPeriod - right.startPeriod ||
      left.endPeriod - right.endPeriod,
  );
}

function dayOnly(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function eventDurationDays(event) {
  const start = parseDateKey(event.date);
  const end = parseDateKey(event.endDate || event.date);
  if (!start || !end) return 0;
  return Math.max(0, Math.round((dayOnly(end) - dayOnly(start)) / 86400000));
}

/** 某一天所在的那次重复的起始日；不是重复事件时就是事件开始日。 */
function latestOccurrenceStart(event, target) {
  const anchor = parseDateKey(event.date);
  if (!anchor) return null;
  const repeat = event.repeat || { type: 'none' };
  const day = dayOnly(target);

  if (repeat.type === 'weekly') {
    const weekdays = repeat.weekdays || [];
    if (!weekdays.length) return null;
    for (let offset = 0; offset < 7; offset += 1) {
      const candidate = addDays(day, -offset);
      if (weekdays.includes(getWeekdayIndex(candidate)) && candidate >= anchor) {
        return candidate;
      }
    }
    return null;
  }

  if (repeat.type === 'monthly') {
    const days = repeat.days || [];
    if (!days.length) return null;
    for (let offset = 0; offset < 31; offset += 1) {
      const candidate = addDays(day, -offset);
      if (days.includes(candidate.getDate()) && candidate >= anchor) return candidate;
    }
    return null;
  }

  if (repeat.type === 'yearly') {
    const month = anchor.getMonth();
    const date = anchor.getDate();
    for (let year = day.getFullYear(); year >= anchor.getFullYear(); year -= 1) {
      let candidate = new Date(year, month, date);
      // Feb 29 in a non-leap year -> last day of February.
      if (candidate.getMonth() !== month) candidate = new Date(year, month + 1, 0);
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

export function isEventOnDate(event, date) {
  return occursOn(event, date);
}

export function getUserEventsForDate(date = new Date()) {
  const dateKey = toDateKey(date);
  return (getRuntimeUserSchedule().events || [])
    .filter((event) => occursOn(event, date))
    .map((event) => {
      const startDate = latestOccurrenceStart(event, date);
      if (!startDate) return null;
      const endDate = addDays(startDate, eventDurationDays(event));
      const sameDay = isSameDay(startDate, endDate);
      const isStart = isSameDay(startDate, date);
      const isEnd = isSameDay(endDate, date);
      const middleDay = !sameDay && !isStart && !isEnd;
      const allDay = Boolean(event.allDay) || middleDay;
      let start = allDay ? null : event.start || null;
      let end = allDay ? null : event.end || null;
      if (!allDay && !sameDay) {
        if (isStart) {
          end = '23:59';
        } else if (isEnd) {
          start = '00:00';
        } else {
          start = '00:00';
          end = '23:59';
        }
      }
      return {
        id: event.id,
        title: event.title,
        type: event.type || DEFAULT_EVENT_TYPE,
        allDay,
        start,
        end,
        location: event.location || '',
        note: event.note || '',
        color: event.color || getEventType(event.type || DEFAULT_EVENT_TYPE).color,
        source: 'user',
        date: dateKey,
        repeat: event.repeat || { type: 'none' },
        crossDay: !sameDay,
        spanStart: toDateKey(startDate),
        spanEnd: toDateKey(endDate),
      };
    })
    .filter(Boolean);
}

/**
 * 当天日程 = 本周课表中当天的课 + 个人日程（含重复规则）。
 * 返回按时间排序的非全天条目；全天的单独返回。
 */
export function getTodaySchedule(date = new Date()) {
  const weekNumber = getWeekNumber(date);
  const weekday = getWeekdayIndex(date);
  const classes =
    weekNumber > 0
      ? getWeekCourses(weekNumber).filter((entry) => entry.day === weekday)
      : [];
  const userEvents = getUserEventsForDate(date);
  const allDay = userEvents.filter((event) => event.allDay);
  const timed = [...classes, ...userEvents.filter((event) => !event.allDay)].sort(
    (left, right) => timeToMinutes(left.start) - timeToMinutes(right.start),
  );

  const now = new Date();
  const isToday = isSameDay(date, now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  let nextId = null;
  if (isToday) {
    const upcoming = timed.find((entry) => timeToMinutes(entry.start) >= nowMinutes);
    const current = timed.find(
      (entry) =>
        timeToMinutes(entry.start) <= nowMinutes && timeToMinutes(entry.end) >= nowMinutes,
    );
    nextId = (upcoming || current)?.id || null;
  }

  return {
    weekNumber,
    allDay,
    timed: timed.map((entry) => ({
      ...entry,
      isNext: entry.id === nextId && timeToMinutes(entry.start) > nowMinutes,
      isCurrent:
        isToday &&
        timeToMinutes(entry.start) <= nowMinutes &&
        timeToMinutes(entry.end) >= nowMinutes,
    })),
  };
}

export function getWeekNumberForDate(date = new Date()) {
  return getWeekNumber(date);
}

export function formatCourseWeeks(weeks = []) {
  return formatWeekRanges(weeks);
}

export const PERIOD_START_TIMES = PERIOD_TIMES;
