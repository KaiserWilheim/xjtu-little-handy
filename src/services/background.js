import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  API_BASE_URL,
  AUTH_TOKEN_KEY,
  BG_POWER_DAY_KEY,
  BG_SCHEDULE_CONFLICTS_KEY,
  BG_SCHEDULE_HASH_KEY,
  BG_STATUS_KEY,
  POWER_NOTIFY_THRESHOLD_DAYS,
  REMINDER_POWER_KEY,
  REMINDER_SCHEDULE_KEY,
} from '../config';
import { getScheduleConflicts, getScheduleSourceHash } from '../data/schedule';
import { toDateKey } from '../utils/date';
import * as engine from './nativeEngine';

const REQUEST_TIMEOUT_MS = 15000;

async function fetchJson(path, token) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function daysUntil(value) {
  if (!value) return null;
  const target = new Date(value);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.max(0, Math.ceil((targetDay.getTime() - today.getTime()) / 86400000));
}

async function readRememberSwitch(key) {
  try {
    const value = await AsyncStorage.getItem(key);
    return value !== '0';
  } catch {
    return true;
  }
}

async function writeStatus(status) {
  try {
    await AsyncStorage.setItem(BG_STATUS_KEY, JSON.stringify(status));
  } catch {
    // 状态只是给设置页看的，写失败不影响巡检。
  }
}

/** 把 App 里已经看到的最新课表状态写进基线，避免后台重复推送。 */
export async function rememberScheduleBaseline() {
  const hash = getScheduleSourceHash();
  if (!hash) return;
  const conflicts = getScheduleConflicts().length;
  try {
    await AsyncStorage.multiSet([
      [BG_SCHEDULE_HASH_KEY, hash],
      [BG_SCHEDULE_CONFLICTS_KEY, String(conflicts)],
    ]);
  } catch {
    // 写失败最多多推一次通知，不影响主流程。
  }
}

async function checkScheduleChange(token) {
  const payload = await fetchJson('/schedule', token);
  const bundle = payload?.bundle || payload;
  if (!bundle || !Array.isArray(bundle.classSchedule)) return { checked: false };

  const hash = bundle.sourceHash || '';
  const conflicts = Array.isArray(bundle.conflicts) ? bundle.conflicts.length : 0;
  const [previousHash, previousConflicts] = await Promise.all([
    AsyncStorage.getItem(BG_SCHEDULE_HASH_KEY),
    AsyncStorage.getItem(BG_SCHEDULE_CONFLICTS_KEY),
  ]);

  const conflictsBefore = Number(previousConflicts) || 0;
  let notified = false;
  let changed = false;
  if (previousHash && (hash !== previousHash || conflicts !== conflictsBefore)) {
    changed = true;
    const result = await engine.notifyNow(
      '课表有更新',
      conflicts !== conflictsBefore
        ? `官方课表有改动，${conflicts} 处和你的修改冲突，点开确认一下`
        : '官方课表有更新，点开看看新安排',
      'schedule',
    );
    notified = Boolean(result?.ok);
  }

  await AsyncStorage.multiSet([
    [BG_SCHEDULE_HASH_KEY, hash],
    [BG_SCHEDULE_CONFLICTS_KEY, String(conflicts)],
  ]).catch(() => {});
  return { checked: true, changed, notified };
}

async function checkPowerLow(token) {
  const status = await fetchJson('/power/status', token);
  if (!status || status.offline) return { checked: false };
  const daysLeft = Number.isFinite(Number(status.daysLeft))
    ? Number(status.daysLeft)
    : daysUntil(status.depletionDate);
  if (daysLeft === null || daysLeft > POWER_NOTIFY_THRESHOLD_DAYS) {
    return { checked: true, changed: false, notified: false };
  }
  const today = toDateKey(new Date());
  const lastDay = await AsyncStorage.getItem(BG_POWER_DAY_KEY).catch(() => null);
  if (lastDay === today) return { checked: true, changed: false, notified: false };
  const balance = status.balance ?? status.balanceYuan;
  const result = await engine.notifyNow(
    '电费余额偏低',
    balance
      ? `预计还能用 ${daysLeft} 天，当前余额 ${balance} 元，记得充值`
      : `预计还能用 ${daysLeft} 天，记得充值`,
    'power',
  );
  await AsyncStorage.setItem(BG_POWER_DAY_KEY, today).catch(() => {});
  return { checked: true, changed: true, notified: Boolean(result?.ok) };
}

/**
 * 前台手动 / 回前台巡检；App 关闭时的巡检由原生引擎负责。
 * 永远不抛错，返回结构化结果给 UI 展示。
 */
export async function runBackgroundCheck(options = {}) {
  const startedAt = Date.now();
  try {
    const token = options.token || (await AsyncStorage.getItem(AUTH_TOKEN_KEY));
    if (!token) return { ok: false, reason: 'no-token', checkedAt: startedAt };
    const [scheduleEnabled, powerEnabled] = await Promise.all([
      readRememberSwitch(REMINDER_SCHEDULE_KEY),
      readRememberSwitch(REMINDER_POWER_KEY),
    ]);
    const schedule = scheduleEnabled ? await checkScheduleChange(token) : { checked: false };
    const power = powerEnabled ? await checkPowerLow(token) : { checked: false };
    const result = {
      ok: true,
      checkedAt: startedAt,
      scheduleChecked: Boolean(schedule.checked),
      powerChecked: Boolean(power.checked),
      scheduleChanged: Boolean(schedule.changed),
      powerNotified: Boolean(power.notified),
      notified: Boolean(schedule.notified || power.notified),
    };
    await writeStatus(result);
    return result;
  } catch (error) {
    const result = { ok: false, reason: 'error', error: String(error?.message || error), checkedAt: startedAt };
    await writeStatus(result);
    return result;
  }
}

/** 把 token / 开关 / 基线交给原生，App 关闭时由原生链式闹钟巡检。 */
export async function configureNativeBackground(token, settings = {}) {
  if (!engine.isAvailable()) return { ok: false, reason: 'unavailable' };
  try {
    const scheduleEnabled = settings.scheduleAlerts !== false;
    const powerEnabled = settings.powerAlerts !== false;
    const baselineHash = getScheduleSourceHash() || '';
    const conflicts = getScheduleConflicts().length;
    const powerNotifyDay = (await AsyncStorage.getItem(BG_POWER_DAY_KEY)) || '';
    const result = await engine.configureBackground({
      token: token || '',
      apiBase: API_BASE_URL,
      scheduleEnabled,
      powerEnabled,
      baselineHash,
      baselineConflicts: conflicts,
      powerNotifyDay,
    });
    return result?.ok ? { ok: true } : { ok: false, reason: 'configure-failed' };
  } catch (error) {
    return { ok: false, reason: 'error', error: String(error?.message || error) };
  }
}

/** 设置页展示：后台是否注册、上次巡检时间与结果。 */
export async function getBackgroundStatus() {
  let native = null;
  if (engine.isAvailable()) {
    native = await engine.getBackgroundStatus();
  }
  let stored = null;
  try {
    const raw = await AsyncStorage.getItem(BG_STATUS_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    stored = null;
  }
  const lastAt = Number(native?.lastRunAt) || Number(stored?.checkedAt) || null;
  return {
    backend: engine.isAvailable() ? 'alarm' : 'none',
    registered: Boolean(native?.enabled),
    last: lastAt
      ? {
          at: lastAt,
          ok: native ? !native.error : Boolean(stored?.ok),
          scheduleChecked: native?.scheduleChecked ?? Boolean(stored?.scheduleChecked),
          powerChecked: native?.powerChecked ?? Boolean(stored?.powerChecked),
          notified: native?.notified ?? Boolean(stored?.notified),
        }
      : stored
        ? { at: stored.checkedAt, ok: Boolean(stored.ok) }
        : null,
  };
}
