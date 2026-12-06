import {
  DEFAULT_COURSE_LEAD,
  DEFAULT_EVENT_LEAD,
  REMINDER_LEAD_OPTIONS,
  REMINDER_MAX_SCHEDULED,
  REMINDER_WINDOW_DAYS,
} from '../config';
import { getUserEventList, getUserEventsForDate, getWeekCourses } from '../data/schedule';
import {
  addDays,
  getWeekNumber,
  getWeekdayIndex,
  parseDateKey,
  toDateKey,
  timeToMinutes,
} from '../utils/date';
import * as engine from './nativeEngine';

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** 某一节课/日程开始前 leadMinutes 分钟的具体时刻。 */
function atWithLead(day, clock, leadMinutes) {
  const minutes = timeToMinutes(clock) - leadMinutes;
  return new Date(startOfDay(day).getTime() + minutes * 60000);
}

function normalizeLead(value, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  if (REMINDER_LEAD_OPTIONS.includes(numeric)) return numeric;
  return REMINDER_LEAD_OPTIONS.reduce(
    (best, option) => (Math.abs(option - numeric) < Math.abs(best - numeric) ? option : best),
    fallback,
  );
}

export async function getAvailability() {
  return engine.isAvailable() ? 'available' : 'unavailable';
}

// 原生引擎不需要 JS 侧注册前台处理器（通知由系统直接展示）。
export async function installNotificationHandler() {
  if (!engine.isAvailable()) return false;
  await engine.ensureChannel();
  return true;
}

export async function ensureChannel() {
  return engine.ensureChannel();
}

/** 'granted' | 'undetermined' | 'denied' | 'unsupported' */
export async function getPermissionStatus() {
  if (!engine.isAvailable()) return 'unsupported';
  return engine.getPermissionStatus();
}

export async function requestPermission() {
  if (!engine.isAvailable()) return false;
  return engine.requestPermission();
}

/** 取消我们自己的所有排程（课前 + 个人日程）。 */
export async function cancelAllReminders() {
  if (!engine.isAvailable()) return false;
  await engine.cancelAll();
  return true;
}

function collectCourseReminders(leadMinutes, now) {
  const today = startOfDay(now);
  const reminders = [];
  for (let offset = 0; offset < REMINDER_WINDOW_DAYS; offset += 1) {
    const day = addDays(today, offset);
    const week = getWeekNumber(day);
    if (!Number.isInteger(week) || week < 1) continue;
    const weekday = getWeekdayIndex(day);
    for (const entry of getWeekCourses(week)) {
      if (entry.day !== weekday) continue;
      const at = atWithLead(day, entry.start, leadMinutes);
      if (at.getTime() <= now.getTime() + 60000) continue;
      reminders.push({
        identifier: `course-${toDateKey(day)}-${entry.id}`,
        date: at,
        title: entry.title,
        body: `${entry.start} 上课 · ${entry.location || '地点待定'}`,
        data: { type: 'course', courseId: entry.courseCode || '' },
      });
    }
  }
  return reminders;
}

function readReminderConfig(rawEvent) {
  const reminder = rawEvent?.reminder;
  if (!reminder || reminder.enabled !== true) return null;
  return { lead: normalizeLead(reminder.leadMinutes, DEFAULT_EVENT_LEAD) };
}

function collectEventReminders(now) {
  const today = startOfDay(now);
  // 直接读原始事件表来判断提醒开关：getUserEventsForDate 返回的每日占位不带 reminder。
  const rawEvents = new Map();
  for (const event of getUserEventList()) {
    rawEvents.set(event.id, event);
  }

  const reminders = [];
  for (let offset = 0; offset < REMINDER_WINDOW_DAYS; offset += 1) {
    const day = addDays(today, offset);
    const dayKey = toDateKey(day);
    for (const entry of getUserEventsForDate(day)) {
      if (entry.allDay) continue;
      if (entry.date !== dayKey || entry.spanStart !== dayKey) continue;
      const config = readReminderConfig(rawEvents.get(entry.id));
      if (!config) continue;
      const at = atWithLead(day, entry.start, config.lead);
      if (at.getTime() <= now.getTime() + 60000) continue;
      reminders.push({
        identifier: `event-${entry.id}-${entry.spanStart}`,
        date: at,
        title: entry.title,
        body: `${entry.start} 开始${entry.location ? ` · ${entry.location}` : ''}`,
        data: { type: 'event', eventId: entry.id },
      });
    }
  }

  // 只出现一次、且日期超出窗口的日程，提前排好一次即可。
  const windowEnd = addDays(today, REMINDER_WINDOW_DAYS);
  for (const event of getUserEventList()) {
    const repeat = event.repeat || { type: 'none' };
    if (repeat.type !== 'none' || event.allDay) continue;
    const start = parseDateKey(event.date);
    if (!start || start < windowEnd) continue;
    const config = readReminderConfig(event);
    if (!config || !event.start) continue;
    const at = atWithLead(start, event.start, config.lead);
    if (at.getTime() <= now.getTime() + 60000) continue;
    reminders.push({
      identifier: `event-${event.id}-${event.date}`,
      date: at,
      title: event.title,
      body: `${event.start} 开始${event.location ? ` · ${event.location}` : ''}`,
      data: { type: 'event', eventId: event.id },
    });
  }

  return reminders;
}

function dedupe(reminders) {
  const seen = new Map();
  for (const item of reminders) {
    seen.set(item.identifier, item);
  }
  return [...seen.values()];
}

/**
 * 重排未来 28 天的课前提醒 + 个人日程提醒。
 * 计算全在 JS，原生只负责把 {id, at, title, body} 排进 AlarmManager。
 */
export async function syncAllReminders(settings = {}) {
  if (!engine.isAvailable()) return { ok: false, reason: 'unavailable' };
  try {
    await engine.ensureChannel();
    const now = new Date();
    const courseEnabled = settings.courseEnabled !== false;
    const leadMinutes = normalizeLead(settings.courseLead, DEFAULT_COURSE_LEAD);
    const reminders = [];
    if (courseEnabled) reminders.push(...collectCourseReminders(leadMinutes, now));
    reminders.push(...collectEventReminders(now));
    const capped = dedupe(reminders).slice(0, REMINDER_MAX_SCHEDULED);
    const result = await engine.scheduleAll(
      capped.map((item) => ({
        id: item.identifier,
        at: item.date.getTime(),
        title: item.title,
        body: item.body,
        type: item.data?.type || 'course',
      })),
    );
    if (result === false) {
      return { ok: false, reason: 'schedule-failed' };
    }
    const scheduled =
      typeof result === 'number' ? result : Number(result?.count) || capped.length;
    return { ok: true, scheduled };
  } catch (error) {
    console.warn('[reminders] 重排提醒失败', error);
    return { ok: false, reason: 'error', error: String(error?.message || error) };
  }
}

/** 立即发一条测试通知：验证权限、通道和通知展示是否正常。 */
export async function scheduleTestNotification() {
  if (!engine.isAvailable()) return { ok: false, reason: 'unavailable' };
  try {
    const permission = await engine.getPermissionStatus();
    if (permission !== 'granted') return { ok: false, reason: 'permission' };
    const posted = await engine.notifyNow(
      '测试提醒',
      '收到这条通知，就说明通知权限和提醒通道都正常。',
      'test',
    );
    return posted === false ? { ok: false, reason: 'notify-failed' } : { ok: true };
  } catch (error) {
    return { ok: false, reason: 'notify-failed', error: String(error?.message || error) };
  }
}

/** 走 AlarmManager 的真实链路：几秒后由 Receiver 发通知，验证排程是否正常。 */
export async function scheduleTestAlarm(seconds = 5) {
  if (!engine.isAvailable()) return { ok: false, reason: 'unavailable' };
  try {
    const scheduled = await engine.scheduleTestAlarm(seconds);
    return scheduled === false
      ? { ok: false, reason: 'alarm-failed' }
      : { ok: true };
  } catch (error) {
    return { ok: false, reason: 'alarm-failed', error: String(error?.message || error) };
  }
}

/** 已排程列表（按下一次触发时间排序），供设置页自查。 */
export async function getScheduledList() {
  const scheduled = await engine.listScheduled();
  return scheduled
    .map((item) => ({
      id: String(item?.id || ''),
      at: Number(item?.at) || 0,
      title: item?.title || '',
      type: item?.type || 'course',
    }))
    .filter((item) => item.at > Date.now())
    .sort((left, right) => left.at - right.at);
}

export async function presentNow({ title, body, data }) {
  if (!engine.isAvailable()) return null;
  return engine.notifyNow(title, body, data?.type || 'notice');
}

/** 给设置页用的自查信息：排了多少条、下一条什么时候。 */
export async function getScheduledSummary() {
  const scheduled = await engine.listScheduled();
  let nextAt = null;
  let nextTitle = '';
  for (const item of scheduled) {
    const at = Number(item?.at) || 0;
    if (!at || at <= Date.now()) continue;
    if (!nextAt || at < nextAt) {
      nextAt = at;
      nextTitle = item?.title || '';
    }
  }
  return { count: scheduled.length, nextAt, nextTitle };
}

export { getBackgroundStatus, runBackgroundCheck } from './background';
