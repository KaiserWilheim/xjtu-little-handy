import { API_BASE_URL } from '../config';
import { DEMO_POWER, getTodaySchedule, getWeekCourses } from '../data/schedule';

export { API_BASE_URL };

// 可选兜底地址，通过环境变量注入；公开仓库不硬编码服务器 IP。
export const API_FALLBACK_BASE_URL =
  process.env.EXPO_PUBLIC_API_FALLBACK_BASE_URL || '';

const REQUEST_TIMEOUT_MS = 8000;
const LOGIN_TIMEOUT_MS = 30000;

async function requestJson(
  path,
  { method = 'GET', body, token, timeout = REQUEST_TIMEOUT_MS } = {},
) {
  const bases = [API_BASE_URL, API_FALLBACK_BASE_URL].filter(Boolean);
  let lastError = null;

  for (const base of bases) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await response.text();
      let payload = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        payload = null;
      }
      if (!response.ok) {
        const error = new Error(payload?.message || `HTTP ${response.status}`);
        error.status = response.status;
        error.code = payload?.code;
        // 4xx 是明确的业务错误，换 IP 也不会变，直接交给 UI。
        if (response.status >= 400 && response.status < 500) throw error;
        lastError = error;
        continue;
      }
      return payload;
    } catch (error) {
      lastError = error;
      if (error?.status >= 400 && error?.status < 500) throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || new Error('Network request failed');
}

export async function loginWithCookies(cookies, room = {}) {
  return requestJson('/auth/login', {
    method: 'POST',
    body: {
      cookies,
      roomId: room?.roomId || '',
      roomName: room?.roomName || '',
    },
    timeout: LOGIN_TIMEOUT_MS,
  });
}

export async function logoutSession(token) {
  return requestJson('/auth/logout', { method: 'POST', token });
}

// 服务器返回三份 JSON 合并后的 bundle。
export async function fetchScheduleBundle(token) {
  const payload = await requestJson('/schedule', { token });
  const bundle = payload?.bundle || payload;
  if (!bundle || !Array.isArray(bundle.classSchedule)) {
    throw new Error('Invalid schedule bundle');
  }
  return bundle;
}

export async function refreshScheduleBundle(token) {
  const payload = await requestJson('/schedule?refresh=1', { token, timeout: 30000 });
  const bundle = payload?.bundle || payload;
  if (!bundle || !Array.isArray(bundle.classSchedule)) {
    throw new Error('Invalid schedule bundle');
  }
  return bundle;
}

export async function syncSchedule(token, { classSchedule, modSchedule, userSchedule }) {
  return requestJson('/sync', {
    method: 'POST',
    token,
    body: { classSchedule, modSchedule, userSchedule },
    timeout: 20000,
  });
}

function daysUntil(dateValue) {
  if (!dateValue) return null;
  const target = new Date(dateValue);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.max(0, Math.ceil((targetDay.getTime() - today.getTime()) / 86400000));
}

function normalizePowerHistory(value) {
  return (Array.isArray(value) ? value : [])
    .filter(
      (item) =>
        item?.at &&
        Number.isFinite(Number(item.balance)) &&
        Number.isFinite(Date.parse(item.at)),
    )
    .map((item) => ({ at: item.at, balance: Number(item.balance) }))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-8);
}

export async function fetchPowerStatus(token, roomId = '', roomName = '') {
  try {
    const params = new URLSearchParams();
    if (roomId) params.set('roomId', roomId);
    if (roomName) params.set('roomName', roomName);
    const query = params.toString() ? `?${params.toString()}` : '';
    const payload = await requestJson(`/power/status${query}`, { token });
    const computedDays = daysUntil(payload.depletionDate);
    return {
      isLow: Boolean(payload.isLow),
      daysLeft:
        computedDays !== null
          ? computedDays
          : Number.isFinite(Number(payload.daysLeft))
            ? Number(payload.daysLeft)
            : null,
      balance: Number.isFinite(Number(payload.balance))
        ? Number(payload.balance)
        : null,
      roomId: payload.roomId || roomId,
      roomName: payload.roomName || roomName,
      roomShort: payload.roomShort || '',
      currency: payload.currency || 'CNY',
      thresholdDays: Number(payload.thresholdDays) || 10,
      depletionDate: payload.depletionDate || null,
      history: normalizePowerHistory(payload.history),
      fetchedAt: payload.fetchedAt || null,
      offline: false,
    };
  } catch (error) {
    return {
      isLow: false,
      daysLeft: null,
      balance: null,
      roomId,
      roomName,
      roomShort: '',
      currency: 'CNY',
      thresholdDays: 10,
      depletionDate: null,
      history: [],
      offline: true,
      // 把服务端的错误码带出来，UI 才能区分“官网没选房间”和“电费服务暂时不可用”，
      // 不再把所有失败都显示成“尚未选择缴费地址”。
      errorCode: error?.code || 'NETWORK',
      errorMessage: error?.message || '',
    };
  }
}

export async function checkForUpdate() {
  return requestJson('/app/latest', { method: 'GET', timeout: 10000 });
}

export async function checkSession(token) {
  const payload = await requestJson('/auth/session', { token });
  if (!payload?.ok) throw new Error('Session check failed');
  return payload;
}

// 这两个函数暂时保留给旧调用方；页面本身直接读本地 JSON。
export async function fetchTodaySchedule(date = new Date()) {
  return getTodaySchedule(date);
}

export async function fetchWeekCourses(weekNumber) {
  return getWeekCourses(weekNumber);
}

// ---------------------------------------------------------------------------
// 设备接口占位（树莓派阶段再实现，本阶段不要调用）
// ---------------------------------------------------------------------------
export const DEVICE_ENDPOINTS = {
  state: `${API_BASE_URL}/device/state`,
  command: `${API_BASE_URL}/device/command`,
};

const DEVICE_DEFERRED = '设备接口已预留，等树莓派阶段再实现。';

export async function fetchDeviceState() {
  throw new Error(DEVICE_DEFERRED);
}

export async function sendDeviceCommand(_command) {
  throw new Error(DEVICE_DEFERRED);
}

export { DEMO_POWER };
