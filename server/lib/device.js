'use strict';

/**
 * 桌面提醒器（树莓派）设备接口。
 *
 * 设计要点：
 * - 设备与 App 的学生令牌完全分离，设备令牌只能读自己绑定学号的状态；
 * - 配对 = 设备码(公开, 出现在 App 列表) + 配对码(只在设备屏幕上)，防止单靠公开信息被劫持；
 * - 设备可主动重新配对（吊销旧令牌），App 也可解绑；
 * - 只读服务器已缓存的电费，轮询绝不触发 SSN relay。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const events = require('./events');

const PAIR_CODE_TTL_MS = 5 * 60 * 1000;
const COMMAND_TTL_MS = 120 * 1000;
const COMMAND_MAX = 20;
const REFRESH_COOLDOWN_MS = 10 * 60 * 1000;
const ONLINE_WINDOW_MS = 10 * 1000;
const ATTEMPTS_MAX = 5;
const POWER_STALE_MS = 6 * 60 * 60 * 1000;
const BODY_LIMIT = 64 * 1024;

const ACTIONS = new Set([
  'test_buzz',
  'test_reminder',
  'show_screen',
  'ack',
  'skip',
  'mute',
  'refresh_schedule',
]);

const CONFLICT_LABELS = {
  create: '新增',
  update: '修改',
  remove: '删除',
  move: '调整',
  delete: '删除',
};

let ctx = null;
const queues = new Map();

class DeviceError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

function fail(status, code, message) {
  return new DeviceError(status, code, message);
}

function configure(injected) {
  ctx = injected;
}

// ---------------------------------------------------------------- 存取与工具

function storeFile() {
  return path.join(ctx.rootDir, 'devices.json');
}

function loadStore() {
  try {
    const raw = fs.readFileSync(storeFile(), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.devices) return { devices: {} };
    return parsed;
  } catch {
    return { devices: {} };
  }
}

function saveStore(store) {
  const file = storeFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store, null, 2), { mode: 0o600 });
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

function randomDigits(length) {
  let out = '';
  while (out.length < length) out += String(crypto.randomInt(0, 10));
  return out;
}

function maskStudentId(value) {
  const text = String(value || '');
  if (!text) return '';
  return text.length > 4 ? text.slice(0, 4) + '****' : text;
}

function nowIso() {
  return new Date().toISOString();
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  const body = JSON.stringify(payload);
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
  }
  res.statusCode = status;
  res.end(body);
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        reject(fail(413, 'BODY_TOO_LARGE', '请求体过大'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(fail(400, 'BAD_JSON', '请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------- 配对码

function uniqueDeviceNo(store, selfId) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = randomDigits(6);
    const taken = Object.values(store.devices).some(
      (item) => item.deviceId !== selfId && item.state === 'pending' && item.deviceNo === candidate,
    );
    if (!taken) return candidate;
  }
  return randomDigits(6);
}

function issueCodes(store, device) {
  const pairCode = randomDigits(6);
  device.deviceNo = uniqueDeviceNo(store, device.deviceId);
  device.pairCodeHash = sha256(pairCode);
  device.pairCodeExpiresAt = new Date(Date.now() + PAIR_CODE_TTL_MS).toISOString();
  device.pairAttempts = 0;
  return pairCode;
}

function purgeExpiredPairings(store) {
  const now = Date.now();
  let changed = false;
  for (const device of Object.values(store.devices)) {
    if (device.state !== 'pending') continue;
    if (!device.pairCodeExpiresAt) continue;
    if (Date.parse(device.pairCodeExpiresAt) > now) continue;
    // 过期后清掉旧码，等设备心跳时重新下发
    device.pairCodeHash = null;
    changed = true;
  }
  return changed;
}

// ---------------------------------------------------------------- 命令队列

function queueOf(deviceId) {
  if (!queues.has(deviceId)) queues.set(deviceId, { seq: 0, items: [] });
  return queues.get(deviceId);
}

function enqueue(deviceId, action, params) {
  const queue = queueOf(deviceId);
  queue.seq += 1;
  const item = { seq: queue.seq, action, params: params || {}, createdAt: nowIso() };
  queue.items.push(item);
  if (queue.items.length > COMMAND_MAX) queue.items.splice(0, queue.items.length - COMMAND_MAX);
  return item;
}

function drainCommands(deviceId, sinceSeq) {
  const queue = queueOf(deviceId);
  const now = Date.now();
  queue.items = queue.items.filter((item) => now - Date.parse(item.createdAt) < COMMAND_TTL_MS);
  return queue.items.filter((item) => item.seq > Number(sinceSeq || 0));
}

// ---------------------------------------------------------------- 鉴权

function deviceByToken(store, req) {
  const token = String((req.headers && req.headers['x-device-token']) || '').trim();
  if (!token) throw fail(401, 'DEVICE_UNAUTHORIZED', '缺少设备令牌');
  const hash = sha256(token);
  const device = Object.values(store.devices).find(
    (item) => item.state === 'paired' && item.tokenHash === hash,
  );
  if (!device) throw fail(401, 'DEVICE_UNPAIRED', '设备未绑定或令牌已失效');
  return device;
}

function studentEntry(req) {
  if (typeof ctx.authStudent !== 'function') throw fail(500, 'NO_AUTH', '服务器未提供 authStudent');
  return ctx.authStudent(req);
}

// ---------------------------------------------------------------- 状态组装

function summarizeConflict(conflict) {
  const label = CONFLICT_LABELS[conflict.type] || conflict.type || '变更';
  return label + '后与官网不一致';
}

function readPower(studentId) {
  const empty = { balance: null, currency: 'CNY', daysLeft: null, isLow: false, fetchedAt: null, stale: true, roomShort: '' };
  try {
    const file = path.join(ctx.userDir(studentId), 'electricity.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const readings = Array.isArray(data.readings) ? data.readings : [];
    const last = readings[readings.length - 1];
    if (!last || !Number.isFinite(Number(last.balance))) return empty;
    const balance = Number(last.balance);
    let prediction = {};
    try {
      prediction = ctx.predictElectricity(readings, balance, last.roomId || '', last.roomName || '', new Date()) || {};
    } catch {
      prediction = {};
    }
    const fetchedAt = data.updatedAt || last.at || null;
    const age = fetchedAt ? Date.now() - Date.parse(fetchedAt) : Infinity;
    return {
      balance,
      currency: 'CNY',
      daysLeft: Number.isFinite(prediction.daysLeft) ? prediction.daysLeft : null,
      isLow: Boolean(prediction.isLow),
      fetchedAt,
      stale: !(age < POWER_STALE_MS),
      roomShort: last.roomShort || '',
    };
  } catch {
    return empty;
  }
}

function bundleMeta(bundle) {
  const stamp = JSON.stringify({
    c: bundle.classSchedule || [],
    m: bundle.modSchedule || {},
    u: bundle.userSchedule || {},
  });
  return sha256(stamp).slice(0, 16);
}

async function buildState(device) {
  const bundle = await ctx.readBundle(device.studentId);
  let session = null;
  try {
    session = await ctx.readSession(device.studentId);
  } catch {
    session = null;
  }

  const now = events.chinaNow();
  const sessions = events.buildDaySessions(
    { classSchedule: bundle.classSchedule, userSchedule: bundle.userSchedule },
    now,
  );
  const picked = events.pickNext(sessions, now);

  const courses = Array.isArray(bundle.classSchedule) ? bundle.classSchedule : [];
  const conflicts = (bundle.conflicts || []).map((conflict) => {
    const course = courses.find((item) => item.id === conflict.courseCode);
    return {
      courseCode: conflict.courseCode,
      name: (course && course.name) || conflict.courseCode,
      type: conflict.type || 'update',
      target: conflict.target || 'course',
      summary: summarizeConflict(conflict),
    };
  });

  const officialMeta = bundle.officialUpdatedAt || null;
  const loginRequired = !session || !session.cookies;

  return {
    generatedAt: nowIso(),
    week: events.getWeekNumber(now),
    weekday: events.weekdayIndex(now),
    weekdayName: events.WEEKDAY_NAMES[events.weekdayIndex(now) - 1],
    semesterStart: events.DEFAULT_SEMESTER_START,
    summer: events.isSummer(now),
    sessions,
    next: picked.next ? { ...picked.next, minutesLeft: events.minutesLeft(picked.next, now) } : null,
    following: picked.following,
    conflicts,
    power: readPower(device.studentId),
    schedule: {
      bundleHash: bundleMeta(bundle),
      officialUpdatedAt: officialMeta,
      lastRefreshedAt: device.lastRefreshAt || null,
      nextRefreshAllowedAt: device.lastRefreshAt
        ? new Date(Date.parse(device.lastRefreshAt) + REFRESH_COOLDOWN_MS).toISOString()
        : null,
    },
    profile: {
      name: device.studentName || (session && session.name) || '同学',
      studentNoMasked: maskStudentId(device.studentId),
    },
    stale: false,
    loginRequired,
    reminderLead: { class: 10, event: 30 },
  };
}

// ---------------------------------------------------------------- 处理器

function handleRegister(body) {
  const deviceId = String(body.deviceId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(deviceId)) {
    throw fail(400, 'BAD_DEVICE_ID', 'deviceId 格式不合法');
  }
  const store = loadStore();
  let device = store.devices[deviceId];

  if (device && device.state === 'paired') {
    // 已配对设备重新注册：必须先解绑/重配，避免被顶掉
    throw fail(409, 'ALREADY_PAIRED', '设备已绑定账号，请先在 App 解绑或在设备上长按重新配对');
  }
  if (!device) {
    device = store.devices[deviceId] = {
      deviceId,
      model: String(body.model || 'unknown').slice(0, 40),
      name: String(body.name || '桌面提醒器').slice(0, 40),
      createdAt: nowIso(),
      state: 'pending',
    };
  }

  const claimSecret = randomHex(32);
  device.claimSecretHash = sha256(claimSecret);
  device.tokenHash = null;
  device.tokenCipher = null;
  device.studentId = null;
  device.studentName = null;
  device.state = 'pending';
  const pairCode = issueCodes(store, device);
  saveStore(store);

  return {
    ok: true,
    status: 'pending',
    deviceNo: device.deviceNo,
    pairCode,
    pairCodeExpiresAt: device.pairCodeExpiresAt,
    claimSecret,
  };
}

function handleHeartbeat(body) {
  const deviceId = String(body.deviceId || '').trim();
  const claimSecret = String(body.claimSecret || '').trim();
  const store = loadStore();
  const device = store.devices[deviceId];
  if (!device) throw fail(404, 'DEVICE_NOT_FOUND', '设备未注册');
  if (!device.claimSecretHash || device.claimSecretHash !== sha256(claimSecret)) {
    throw fail(403, 'BAD_CLAIM_SECRET', '设备凭据不匹配');
  }

  if (device.state === 'paired' && device.tokenCipher) {
    const token = ctx.decrypt(device.tokenCipher);
    device.lastSeenAt = nowIso();
    saveStore(store);
    return {
      ok: true,
      status: 'paired',
      deviceToken: token,
      profile: { name: device.studentName || '同学', studentNoMasked: maskStudentId(device.studentId) },
    };
  }

  let pairCode = null;
  if (!device.pairCodeHash || !device.pairCodeExpiresAt || Date.parse(device.pairCodeExpiresAt) < Date.now()) {
    pairCode = issueCodes(store, device);
  }
  device.lastSeenAt = nowIso();
  saveStore(store);

  return {
    ok: true,
    status: 'pending',
    deviceNo: device.deviceNo,
    pairCode,
    pairCodeExpiresAt: device.pairCodeExpiresAt,
  };
}

function handlePending(req) {
  studentEntry(req);
  const store = loadStore();
  if (purgeExpiredPairings(store)) saveStore(store);
  const now = Date.now();
  const devices = Object.values(store.devices)
    .filter((device) => device.state === 'pending' && device.pairCodeExpiresAt && Date.parse(device.pairCodeExpiresAt) > now)
    .map((device) => ({
      deviceNo: device.deviceNo,
      name: device.name,
      model: device.model,
      waitingSince: device.createdAt,
      pairCodeExpiresAt: device.pairCodeExpiresAt,
    }))
    .sort((left, right) => String(left.waitingSince).localeCompare(String(right.waitingSince)));
  return { ok: true, devices };
}

async function handlePair(req, body) {
  const entry = studentEntry(req);
  const deviceNo = String(body.deviceNo || '').trim();
  const pairCode = String(body.pairCode || '').trim();
  if (!/^\d{6}$/.test(deviceNo) || !/^\d{6}$/.test(pairCode)) {
    throw fail(400, 'BAD_PAIR_INPUT', '设备码和配对码都必须是 6 位数字');
  }

  const store = loadStore();
  const device = Object.values(store.devices).find(
    (item) => item.deviceNo === deviceNo && (item.state === 'pending' || item.state === 'paired'),
  );
  if (!device) throw fail(404, 'DEVICE_NOT_FOUND', '服务器上找不到这个设备码');
  if (device.state === 'paired' && device.studentId === entry.studentId) {
    return { ok: true, device: { deviceId: device.deviceId, deviceNo: device.deviceNo, name: device.name, pairedAt: device.pairedAt } };
  }
  if (device.state === 'paired') throw fail(409, 'DEVICE_TAKEN', '设备已被其他账号绑定');
  if (!device.pairCodeHash || !device.pairCodeExpiresAt || Date.parse(device.pairCodeExpiresAt) < Date.now()) {
    throw fail(410, 'PAIR_CODE_EXPIRED', '配对码已过期，请等设备刷新出新的配对码');
  }
  if (device.pairAttempts >= ATTEMPTS_MAX) {
    throw fail(429, 'TOO_MANY_ATTEMPTS', '配对码错误次数过多，已作废，请等设备刷新');
  }
  if (device.pairCodeHash !== sha256(pairCode)) {
    device.pairAttempts = (device.pairAttempts || 0) + 1;
    if (device.pairAttempts >= ATTEMPTS_MAX) device.pairCodeHash = null;
    saveStore(store);
    throw fail(403, 'PAIR_CODE_INVALID', '配对码不正确，还可以试 ' + Math.max(0, ATTEMPTS_MAX - device.pairAttempts) + ' 次');
  }

  let session = null;
  try {
    session = await ctx.readSession(entry.studentId);
  } catch {
    session = null;
  }

  const token = randomHex(32);
  device.state = 'paired';
  device.studentId = entry.studentId;
  device.studentName = (session && session.name) || '同学';
  device.name = String(body.name || device.name || '桌面提醒器').slice(0, 40);
  device.tokenHash = sha256(token);
  device.tokenCipher = ctx.encrypt(token);
  device.pairedAt = nowIso();
  device.pairCodeHash = null;
  device.pairAttempts = 0;
  saveStore(store);

  return {
    ok: true,
    device: {
      deviceId: device.deviceId,
      deviceNo: device.deviceNo,
      name: device.name,
      pairedAt: device.pairedAt,
      studentNoMasked: maskStudentId(device.studentId),
    },
  };
}

async function handlePoll(req, body) {
  const store = loadStore();
  const device = deviceByToken(store, req);

  device.lastSeenAt = nowIso();
  device.lastScreen = String(body.screen || '').slice(0, 32) || device.lastScreen || '';
  device.lastStatus = String(body.status || '').slice(0, 32) || device.lastStatus || '';
  if (Array.isArray(body.events) && body.events.length) {
    const incoming = body.events.slice(0, 20).map((item) => ({
      type: String(item.type || '').slice(0, 32),
      eventId: String(item.eventId || '').slice(0, 120),
      at: String(item.at || nowIso()).slice(0, 40),
    }));
    device.lastEvents = incoming.concat(Array.isArray(device.lastEvents) ? device.lastEvents : []).slice(0, 10);
    device.lastEvent = incoming[incoming.length - 1] || device.lastEvent || null;
  }
  saveStore(store);

  const state = await buildState(device);
  const commands = drainCommands(device.deviceId, body.sinceSeq);

  return {
    ok: true,
    serverTime: nowIso(),
    nextSeq: queueOf(device.deviceId).seq,
    state,
    commands,
    device: { name: device.name, online: true },
  };
}

async function handleSyncCall(req, body) {
  const store = loadStore();
  const device = deviceByToken(store, req);
  const mode = String(body.mode || 'auto');

  if (mode !== 'refresh') {
    const bundle = await ctx.readBundle(device.studentId);
    return {
      ok: true,
      mode: 'auto',
      bundleHash: bundleMeta(bundle),
      officialUpdatedAt: bundle.officialUpdatedAt || null,
      lastRefreshedAt: device.lastRefreshAt || null,
      nextRefreshAllowedAt: device.lastRefreshAt
        ? new Date(Date.parse(device.lastRefreshAt) + REFRESH_COOLDOWN_MS).toISOString()
        : null,
    };
  }

  const last = device.lastRefreshAt ? Date.parse(device.lastRefreshAt) : 0;
  const wait = last + REFRESH_COOLDOWN_MS - Date.now();
  if (last && wait > 0) {
    return { ok: false, code: 'COOLDOWN', message: '刚抓取过，请稍后再试', retryAfterMs: wait };
  }

  try {
    const result = await ctx.refreshStudentSchedule(device.studentId, { source: 'device' });
    device.lastRefreshAt = nowIso();
    saveStore(store);
    const bundle = await ctx.readBundle(device.studentId);
    return {
      ok: true,
      mode: 'refresh',
      refreshedAt: result && result.refreshedAt ? result.refreshedAt : device.lastRefreshAt,
      bundleHash: bundleMeta(bundle),
      officialUpdatedAt: bundle.officialUpdatedAt || null,
    };
  } catch (error) {
    const code = error && error.code ? error.code : 'FETCH_FAILED';
    const status = error && error.status ? error.status : 502;
    if (status === 401) return { ok: false, code: 'LOGIN_REQUIRED', message: '学校登录态已失效' };
    return { ok: false, code, message: (error && error.message) || '重新抓取失败' };
  }
}

function handleRepair(req) {
  const store = loadStore();
  const device = deviceByToken(store, req);
  device.state = 'pending';
  device.studentId = null;
  device.studentName = null;
  device.tokenHash = null;
  device.tokenCipher = null;
  device.lastRefreshAt = null;
  const pairCode = issueCodes(store, device);
  saveStore(store);
  return {
    ok: true,
    status: 'pending',
    deviceNo: device.deviceNo,
    pairCode,
    pairCodeExpiresAt: device.pairCodeExpiresAt,
  };
}

function handleList(req) {
  const entry = studentEntry(req);
  const store = loadStore();
  const now = Date.now();
  const devices = Object.values(store.devices)
    .filter((device) => device.state === 'paired' && device.studentId === entry.studentId)
    .map((device) => ({
      deviceId: device.deviceId,
      deviceNo: device.deviceNo,
      name: device.name,
      model: device.model,
      pairedAt: device.pairedAt,
      lastSeenAt: device.lastSeenAt || null,
      online: Boolean(device.lastSeenAt) && now - Date.parse(device.lastSeenAt) < ONLINE_WINDOW_MS,
      lastScreen: device.lastScreen || '',
      lastStatus: device.lastStatus || '',
      lastEvent: device.lastEvent || null,
      lastEvents: Array.isArray(device.lastEvents) ? device.lastEvents.slice(0, 3) : [],
    }))
    .sort((left, right) => String(left.pairedAt).localeCompare(String(right.pairedAt)));
  return { ok: true, devices, onlineWindowMs: ONLINE_WINDOW_MS };
}

function handleCommand(req, body) {
  const entry = studentEntry(req);
  const store = loadStore();
  const deviceId = String(body.deviceId || '').trim();
  const action = String(body.action || '').trim();
  if (!deviceId) throw fail(400, 'BAD_DEVICE_ID', '缺少 deviceId');
  if (!ACTIONS.has(action)) throw fail(400, 'BAD_ACTION', '不支持的命令: ' + action);

  const device = store.devices[deviceId];
  if (!device || device.state !== 'paired' || device.studentId !== entry.studentId) {
    throw fail(404, 'DEVICE_NOT_FOUND', '设备不存在或不属于当前账号');
  }

  const params = body.params && typeof body.params === 'object' ? body.params : {};
  const item = enqueue(deviceId, action, params);
  return { ok: true, seq: item.seq, action };
}

function handleUnpair(req, body) {
  const entry = studentEntry(req);
  const store = loadStore();
  const deviceId = String(body.deviceId || '').trim();
  const device = store.devices[deviceId];
  if (!device || device.studentId !== entry.studentId) {
    throw fail(404, 'DEVICE_NOT_FOUND', '设备不存在或不属于当前账号');
  }
  delete store.devices[deviceId];
  queues.delete(deviceId);
  saveStore(store);
  return { ok: true, removed: true, deviceId };
}

// ---------------------------------------------------------------- 入口

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const op = url.pathname.replace(/^\/api\/device\//, '').replace(/\/+$/, '');
  const method = String(req.method || 'GET').toUpperCase();

  try {
    const body = method === 'POST' || method === 'PUT' ? await readBody(req) : {};

    if (op === 'register' && method === 'POST') return sendJson(res, 200, handleRegister(body));
    if (op === 'heartbeat' && method === 'POST') return sendJson(res, 200, handleHeartbeat(body));
    if (op === 'poll' && method === 'POST') return sendJson(res, 200, await handlePoll(req, body));
    if (op === 'sync' && method === 'POST') return sendJson(res, 200, await handleSyncCall(req, body));
    if (op === 're-pair' && method === 'POST') return sendJson(res, 200, handleRepair(req));
    if (op === 'pending' && method === 'GET') return sendJson(res, 200, handlePending(req));
    if (op === 'pair' && method === 'POST') return sendJson(res, 200, await handlePair(req, body));
    if (op === 'list' && method === 'GET') return sendJson(res, 200, handleList(req));
    if (op === 'command' && method === 'POST') return sendJson(res, 200, handleCommand(req, body));
    if (op === 'unpair' && method === 'POST') return sendJson(res, 200, handleUnpair(req, body));

    return sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: '设备接口不存在: ' + op });
  } catch (error) {
    const status = error instanceof DeviceError ? error.status : Number(error && error.status) || 500;
    const code = error instanceof DeviceError ? error.code : (error && error.code) || 'DEVICE_INTERNAL_ERROR';
    if (status >= 500) console.error('[device]', error);
    return sendJson(res, status, { ok: false, code, message: (error && error.message) || String(error) });
  }
}

module.exports = {
  configure,
  handle,
  // 供测试脚本直接调用
  _internals: {
    sha256,
    randomDigits,
    maskStudentId,
    summarizeConflict,
    bundleMeta,
    uniqueDeviceNo,
    queueOf,
    drainCommands,
    enqueue,
    ACTIONS,
  },
};