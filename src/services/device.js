import { requestJson } from './api';

/**
 * 桌面提醒器（树莓派）设备接口封装。
 * 设备令牌只在设备侧使用，App 这边一直用学生 Bearer。
 */

export async function listPendingDevices(token) {
  const payload = await requestJson('/device/pending', { token });
  return Array.isArray(payload?.devices) ? payload.devices : [];
}

export async function pairDevice(token, { deviceNo, pairCode, name }) {
  const payload = await requestJson('/device/pair', {
    method: 'POST',
    token,
    body: { deviceNo, pairCode, name },
  });
  return payload?.device || null;
}

export async function listDevices(token) {
  const payload = await requestJson('/device/list', { token });
  return Array.isArray(payload?.devices) ? payload.devices : [];
}

export async function sendDeviceCommand(token, deviceId, action, params = {}) {
  return requestJson('/device/command', {
    method: 'POST',
    token,
    body: { deviceId, action, params },
  });
}

export async function unpairDevice(token, deviceId) {
  return requestJson('/device/unpair', {
    method: 'POST',
    token,
    body: { deviceId },
  });
}

export function deviceActionLabelKey(action) {
  if (action === 'test_buzz') return 'device.testBuzz';
  if (action === 'test_reminder') return 'device.testReminder';
  if (action === 'refresh_schedule') return 'device.refreshSchedule';
  return 'device.action.' + action;
}
