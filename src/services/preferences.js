import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import {
  DEFAULT_COURSE_LEAD,
  DEFAULT_POWER_ALERT_MODE,
  ELECTRICITY_ROOM_KEY,
  ELECTRICITY_ROOM_NAME,
  POWER_ALERT_MODE_KEY,
  REMINDER_COURSE_KEY,
  REMINDER_COURSE_LEAD_KEY,
  REMINDER_POWER_KEY,
  REMINDER_SCHEDULE_KEY,
} from '../config';

export const POWER_MODE_ALWAYS = 'always';
export const POWER_MODE_LOW = 'low';

let powerMode = DEFAULT_POWER_ALERT_MODE;
let roomName = ELECTRICITY_ROOM_NAME;
let loaded = false;
const listeners = new Set();
const roomListeners = new Set();

function notify() {
  listeners.forEach((listener) => listener());
}

export function getPowerAlertMode() {
  return powerMode;
}

export function subscribePowerAlertMode(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePowerAlertMode() {
  return useSyncExternalStore(
    subscribePowerAlertMode,
    getPowerAlertMode,
    () => DEFAULT_POWER_ALERT_MODE,
  );
}

export async function loadPowerAlertMode() {
  if (loaded) return powerMode;
  loaded = true;
  try {
    const saved = await AsyncStorage.getItem(POWER_ALERT_MODE_KEY);
    if (saved === POWER_MODE_ALWAYS || saved === POWER_MODE_LOW) {
      powerMode = saved;
      notify();
    }
  } catch {
    // Keep the default; this is only a display preference.
  }
  return powerMode;
}

export async function setPowerAlertMode(nextMode) {
  if (nextMode !== POWER_MODE_ALWAYS && nextMode !== POWER_MODE_LOW) return;
  powerMode = nextMode;
  notify();
  try {
    await AsyncStorage.setItem(POWER_ALERT_MODE_KEY, nextMode);
  } catch {
    // Best effort; the runtime value still changes for this session.
  }
}

function notifyRoom() {
  roomListeners.forEach((listener) => listener());
}

export function getElectricityRoomName() {
  return roomName;
}

export function subscribeElectricityRoom(listener) {
  roomListeners.add(listener);
  return () => roomListeners.delete(listener);
}

export function useElectricityRoomName() {
  return useSyncExternalStore(
    subscribeElectricityRoom,
    getElectricityRoomName,
    () => ELECTRICITY_ROOM_NAME,
  );
}

export async function loadElectricityRoomName() {
  try {
    const saved = await AsyncStorage.getItem(ELECTRICITY_ROOM_KEY);
    if (saved) {
      roomName = saved;
      notifyRoom();
    }
  } catch {
    // Keep the build default.
  }
  return roomName;
}

export async function setElectricityRoomName(nextName) {
  const value = String(nextName || '').trim().toUpperCase();
  if (!value) return;
  roomName = value;
  notifyRoom();
  try {
    await AsyncStorage.setItem(ELECTRICITY_ROOM_KEY, value);
  } catch {
    // Best effort; the runtime value still changes for this session.
  }
}

// ---------------------------------------------------------------------------
// 通知设置（课前 / 调课 / 电费）
// ---------------------------------------------------------------------------
// useSyncExternalStore 要求快照稳定，所以这里只缓存一个对象，改动时整体替换。
const DEFAULT_REMINDER_SETTINGS = {
  courseEnabled: true,
  courseLead: DEFAULT_COURSE_LEAD,
  scheduleAlerts: true,
  powerAlerts: true,
};

let reminderSettings = { ...DEFAULT_REMINDER_SETTINGS };
let reminderLoaded = false;
const reminderListeners = new Set();

function publishReminderSettings(next) {
  reminderSettings = { ...reminderSettings, ...next };
  reminderListeners.forEach((listener) => listener());
}

export function getReminderSettings() {
  return reminderSettings;
}

export function subscribeReminderSettings(listener) {
  reminderListeners.add(listener);
  return () => reminderListeners.delete(listener);
}

export function useReminderSettings() {
  return useSyncExternalStore(
    subscribeReminderSettings,
    getReminderSettings,
    () => DEFAULT_REMINDER_SETTINGS,
  );
}

function parseLead(value, fallback) {
  const minutes = Number(value);
  return [5, 10, 15, 20, 25, 30].includes(minutes) ? minutes : fallback;
}

export async function loadReminderPreferences() {
  if (reminderLoaded) return reminderSettings;
  reminderLoaded = true;
  try {
    const [course, lead, schedule, power] = await Promise.all([
      AsyncStorage.getItem(REMINDER_COURSE_KEY),
      AsyncStorage.getItem(REMINDER_COURSE_LEAD_KEY),
      AsyncStorage.getItem(REMINDER_SCHEDULE_KEY),
      AsyncStorage.getItem(REMINDER_POWER_KEY),
    ]);
    publishReminderSettings({
      courseEnabled: course === null ? true : course === '1',
      courseLead: parseLead(lead, DEFAULT_COURSE_LEAD),
      scheduleAlerts: schedule === null ? true : schedule === '1',
      powerAlerts: power === null ? true : power === '1',
    });
  } catch {
    // 读取失败就用默认值，不影响 App 启动。
  }
  return reminderSettings;
}

async function persistReminder(key, enabled) {
  try {
    await AsyncStorage.setItem(key, enabled ? '1' : '0');
  } catch {
    // 本次运行仍然生效。
  }
}

export async function setCourseReminderEnabled(enabled) {
  publishReminderSettings({ courseEnabled: Boolean(enabled) });
  await persistReminder(REMINDER_COURSE_KEY, Boolean(enabled));
}

export async function setCourseReminderLead(minutes) {
  const lead = parseLead(minutes, DEFAULT_COURSE_LEAD);
  publishReminderSettings({ courseLead: lead });
  try {
    await AsyncStorage.setItem(REMINDER_COURSE_LEAD_KEY, String(lead));
  } catch {
    // 同上。
  }
}

export async function setScheduleAlertsEnabled(enabled) {
  publishReminderSettings({ scheduleAlerts: Boolean(enabled) });
  await persistReminder(REMINDER_SCHEDULE_KEY, Boolean(enabled));
}

export async function setPowerAlertsEnabled(enabled) {
  publishReminderSettings({ powerAlerts: Boolean(enabled) });
  await persistReminder(REMINDER_POWER_KEY, Boolean(enabled));
}
