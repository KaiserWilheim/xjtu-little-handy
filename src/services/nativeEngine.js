import { NativeModules } from 'react-native';

// 唯一的能力开关：原生通知引擎存在就可用，不存在所有方法都静默降级。
// 这样删除原生实现时，JS 一行都不用改。
const bridge = NativeModules?.JsReminderEngine || null;

function call(method, ...args) {
  if (!bridge || typeof bridge[method] !== 'function') return Promise.resolve(null);
  try {
    const result = bridge[method](...args);
    return result && typeof result.then === 'function' ? result : Promise.resolve(result);
  } catch (error) {
    console.warn('[nativeEngine] 调用失败', method, error);
    return Promise.resolve(null);
  }
}

export function isAvailable() {
  return Boolean(bridge);
}

export function ensureChannel() {
  return call('ensureChannel');
}

export function scheduleAll(reminders) {
  return call('scheduleAll', JSON.stringify(reminders || []));
}

export function cancelAll() {
  return call('cancelAll');
}

export async function listScheduled() {
  const raw = await call('listScheduled');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

export async function getPermissionStatus() {
  const status = await call('getPermissionStatus');
  return typeof status === 'string' ? status : 'denied';
}

export async function requestPermission() {
  const granted = await call('requestPermission');
  return Boolean(granted);
}

export function notifyNow(title, body, type = 'notice') {
  return call('notifyNow', title, body, type);
}

export function scheduleTestAlarm(seconds = 5) {
  return call('scheduleTestAlarm', Math.max(1, Number(seconds) || 5));
}

export function configureBackground(config) {
  return call('configureBackground', JSON.stringify(config || {}));
}

export async function getBackgroundStatus() {
  const raw = await call('getBackgroundStatus');
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (error) {
    return null;
  }
}

export function runBackgroundCheckNow() {
  return call('runBackgroundCheckNow');
}
