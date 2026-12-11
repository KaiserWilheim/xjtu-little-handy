#!/usr/bin/env node
/**
 * 服务器端纯函数 / 设备链路测试（不依赖 Node-RED、不发真实请求）。
 * 用法：node server/scripts/test-device.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const events = require('../lib/events.js');
const device = require('../lib/device.js');

let passed = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log('  ok  ' + name);
    })
    .catch((error) => {
      console.error('  FAIL ' + name);
      console.error(error && error.stack ? error.stack : error);
      process.exitCode = 1;
    });
}

// ---------------------------------------------------------------- events

const NOW = new Date('2026-12-11T00:30:00Z'); // 中国时间 08:30

await check('周次：学期首周为第 1 周', () => {
  assert.equal(events.getWeekNumber(new Date('2026-09-14T02:00:00Z')), 1);
  assert.equal(events.getWeekNumber(new Date('2026-09-20T02:00:00Z')), 1);
  assert.equal(events.getWeekNumber(new Date('2026-09-21T02:00:00Z')), 2);
});

await check('冬夏作息：5/1、9/30 为夏季，4/30、10/1 为冬季', () => {
  assert.equal(events.isSummer(new Date('2026-04-30T02:00:00Z')), false);
  assert.equal(events.isSummer(new Date('2026-05-01T02:00:00Z')), true);
  assert.equal(events.isSummer(new Date('2026-09-30T02:00:00Z')), true);
  assert.equal(events.isSummer(new Date('2026-10-01T02:00:00Z')), false);
});

await check('节次时间：夏季只有第 5 节之后后移 30 分钟', () => {
  const winter = events.periodTimes(new Date('2026-12-01T02:00:00Z'));
  const summer = events.periodTimes(new Date('2026-06-01T02:00:00Z'));
  assert.equal(winter.start[0], '08:00');
  assert.equal(summer.start[0], '08:00');
  assert.equal(winter.start[4], '14:00');
  assert.equal(summer.start[4], '14:30');
  assert.equal(winter.end[9], '21:00');
  assert.equal(summer.end[9], '21:30');
});

await check('个人日程：单次 / 每周 / 每月 / 每年', () => {
  const target = events.parseKey('2026-12-11');
  const once = { id: 'e1', title: '单次', date: '2026-12-11', start: '10:00', end: '11:00' };
  assert.equal(events.occursOn(once, target), true);
  assert.equal(events.occursOn(once, events.parseKey('2026-12-12')), false);

  // 2026-12-11 是周五
  const weekly = { id: 'e2', title: '每周', date: '2026-11-06', repeat: { type: 'weekly', weekdays: [5] }, start: '09:00', end: '09:30' };
  assert.equal(events.occursOn(weekly, target), true);
  assert.equal(events.occursOn(weekly, events.parseKey('2026-12-10')), false);

  const monthly = { id: 'e3', title: '每月', date: '2026-06-11', repeat: { type: 'monthly', days: [11] } };
  assert.equal(events.occursOn(monthly, target), true);
  assert.equal(events.occursOn(monthly, events.parseKey('2026-12-12')), false);

  const yearly = { id: 'e4', title: '每年', date: '2026-12-11', repeat: { type: 'yearly' } };
  assert.equal(events.occursOn(yearly, events.parseKey('2027-12-11')), true);
  assert.equal(events.occursOn(yearly, events.parseKey('2027-12-12')), false);
});

await check('跨天日程：中间那天算全天', () => {
  const event = { id: 'e5', title: '出差', date: '2026-12-10', endDate: '2026-12-12', start: '09:00', end: '18:00' };
  const middle = events.eventsOnDate([event], events.parseKey('2026-12-11'));
  assert.equal(middle.length, 1);
  assert.equal(middle[0].allDay, true);
});

await check('当天时间轴：课程与日程合并并按开始时间排序', () => {
  const now = events.chinaNow();
  const week = events.getWeekNumber(now);
  const day = events.weekdayIndex(now);
  const schedule = [
    { id: 'C1', name: '数据库系统', arrangements: [{ day, week: [week], start: 1, end: 2, place: '1-6066' }] },
  ];
  const userSchedule = { events: [{ id: 'e1', title: '交作业', date: events.dateKey(now), start: '23:00', end: '23:30' }] };
  const sessions = events.buildDaySessions({ classSchedule: schedule, userSchedule }, now);
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].kind, 'class');
  assert.equal(sessions[1].kind, 'event');
  assert.ok(sessions[0].startAt.endsWith('+08:00'));
});

await check('下一节：跳过已结束的，following 取下一条', () => {
  const sessions = [
    { name: 'A', allDay: false, startAt: '2026-12-11T08:00:00+08:00', endAt: '2026-12-11T09:00:00+08:00' },
    { name: 'B', allDay: false, startAt: '2026-12-11T10:00:00+08:00', endAt: '2026-12-11T11:00:00+08:00' },
  ];
  const picked = events.pickNext(sessions, new Date('2026-12-11T02:30:00Z'));
  assert.equal(picked.next.name, 'B');
  assert.equal(picked.following, null);
});

// ---------------------------------------------------------------- device 工具

await check('工具函数：6 位码、学号脱敏、设备码不重复', () => {
  const store = { devices: {} };
  const seen = new Set();
  for (let i = 0; i < 50; i += 1) {
    const code = device._internals.randomDigits(6);
    assert.match(code, /^[0-9]{6}$/);
    const no = device._internals.uniqueDeviceNo(store, 'x');
    assert.match(no, /^[0-9]{6}$/);
    seen.add(no);
  }
  assert.ok(seen.size > 40);
  assert.equal(device._internals.maskStudentId('2023123456'), '2023****');
});

// ---------------------------------------------------------------- 整条链路

function makeCtx(rootDir) {
  const now = events.chinaNow();
  const week = events.getWeekNumber(now);
  const day = events.weekdayIndex(now);
  const bundle = {
    version: 1,
    generatedAt: new Date().toISOString(),
    officialUpdatedAt: '2026-12-01T00:00:00.000Z',
    classSchedule: [
      { id: 'COMP401527', name: '数据库系统', teacher: '任雪斌', arrangements: [{ day, week: [week], start: 1, end: 4, place: '1-6066' }] },
    ],
    modSchedule: { changes: [] },
    userSchedule: { events: [] },
    conflicts: [],
  };
  return {
    rootDir,
    readBundle: async () => bundle,
    readSession: async () => ({ name: '测试同学', cookies: 'SESSION=abc', semesterCode: '2026-2027-1' }),
    authStudent: (req) => {
      const header = String((req.headers && req.headers.authorization) || '');
      if (!header.startsWith('Bearer ')) {
        const error = new Error('缺少登录 token');
        error.status = 401;
        error.code = 'UNAUTHORIZED';
        throw error;
      }
      return { studentId: '2023123456', name: '测试同学' };
    },
    refreshStudentSchedule: async () => ({ refreshedAt: new Date().toISOString() }),
    predictElectricity: () => ({ daysLeft: 8, isLow: true }),
    encrypt: (value) => 'enc:' + Buffer.from(String(value)).toString('base64'),
    decrypt: (value) => Buffer.from(String(value).replace(/^enc:/, ''), 'base64').toString('utf8'),
    userDir: (studentId) => path.join(rootDir, 'users', studentId),
    hashJson: (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex'),
  };
}

function makeRes() {
  return {
    headersSent: false,
    statusCode: 200,
    headers: {},
    payload: null,
    setHeader(key, value) {
      this.headers[key.toLowerCase()] = value;
    },
    end(body) {
      this.headersSent = true;
      this.payload = body ? JSON.parse(body) : null;
    },
  };
}

function makeReq(method, op, { body, headers } = {}) {
  return { method, url: '/api/device/' + op, headers: headers || {}, body: body || {} };
}

await check('设备链路：注册 → 待配对 → 配对 → 心跳拿令牌 → 轮询 → 命令 → 重配', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xjtu-device-'));
  const userDir = path.join(root, 'users', '2023123456');
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(
    path.join(userDir, 'electricity.json'),
    JSON.stringify({
      updatedAt: new Date().toISOString(),
      readings: [{ at: new Date().toISOString(), balance: 12.3, roomId: '1', roomName: '东1-101', roomShort: '东1-101' }],
    }),
  );
  device.configure(makeCtx(root));
  const studentAuth = { authorization: 'Bearer student-token' };

  // 1) 设备注册
  let res = makeRes();
  await device.handle(makeReq('POST', 'register', { body: { deviceId: 'dev-test-0001', model: 'raspberrypi-3b' } }), res);
  assert.equal(res.payload.ok, true);
  assert.match(res.payload.deviceNo, /^[0-9]{6}$/);
  const { deviceNo } = res.payload;
  const pairCode = res.payload.pairCode;
  const claimSecret = res.payload.claimSecret;
  assert.match(pairCode, /^[0-9]{6}$/);

  // 2) 未登录不允许看待配对列表
  res = makeRes();
  await device.handle(makeReq('GET', 'pending'), res);
  assert.equal(res.payload.code, 'UNAUTHORIZED');

  // 3) 学生能看到待配对设备（但看不到配对码）
  res = makeRes();
  await device.handle(makeReq('GET', 'pending', { headers: studentAuth }), res);
  assert.equal(res.payload.devices.length, 1);
  assert.equal(res.payload.devices[0].deviceNo, deviceNo);
  assert.equal(res.payload.devices[0].pairCode, undefined);

  // 4) 配对码错误
  res = makeRes();
  await device.handle(makeReq('POST', 'pair', { body: { deviceNo, pairCode: '000000' }, headers: studentAuth }), res);
  assert.equal(res.payload.code, 'PAIR_CODE_INVALID');

  // 5) 配对码正确
  res = makeRes();
  await device.handle(makeReq('POST', 'pair', { body: { deviceNo, pairCode, name: '宿舍桌面器' }, headers: studentAuth }), res);
  assert.equal(res.payload.ok, true);
  assert.equal(res.payload.device.name, '宿舍桌面器');

  // 6) 心跳换令牌
  res = makeRes();
  await device.handle(makeReq('POST', 'heartbeat', { body: { deviceId: 'dev-test-0001', claimSecret } }), res);
  assert.equal(res.payload.status, 'paired');
  const token = res.payload.deviceToken;
  assert.ok(token && token.length >= 32);
  assert.equal(res.payload.profile.studentNoMasked, '2023****');

  // 7) 无令牌轮询被拒
  res = makeRes();
  await device.handle(makeReq('POST', 'poll', { body: { sinceSeq: 0 } }), res);
  assert.equal(res.payload.code, 'DEVICE_UNAUTHORIZED');

  // 8) 轮询拿到状态
  res = makeRes();
  await device.handle(makeReq('POST', 'poll', { body: { sinceSeq: 0, screen: 'next' }, headers: { 'x-device-token': token } }), res);
  assert.equal(res.payload.ok, true);
  assert.ok(res.payload.state.sessions.length >= 1);
  assert.equal(res.payload.state.sessions[0].name, '数据库系统');
  // 当前时间可能已经下课，next 允许为 null，但只要有就必须是这门课
  assert.ok(res.payload.state.next === null || res.payload.state.next.name === '数据库系统');
  assert.equal(res.payload.state.power.isLow, true);
  assert.equal(res.payload.state.profile.studentNoMasked, '2023****');
  assert.ok(res.payload.state.schedule.bundleHash);
  const firstSeq = res.payload.nextSeq;

  // 9) App 下发测试命令 → 设备下一次轮询收到
  res = makeRes();
  await device.handle(makeReq('POST', 'command', { body: { deviceId: 'dev-test-0001', action: 'test_reminder' }, headers: studentAuth }), res);
  assert.equal(res.payload.ok, true);

  res = makeRes();
  await device.handle(makeReq('POST', 'poll', { body: { sinceSeq: firstSeq }, headers: { 'x-device-token': token } }), res);
  assert.equal(res.payload.commands.length, 1);
  assert.equal(res.payload.commands[0].action, 'test_reminder');

  // 10) 设备上报事件 → App 列表可见
  res = makeRes();
  await device.handle(
    makeReq('POST', 'poll', {
      body: { sinceSeq: res.payload ? 0 : 0, events: [{ type: 'acked', eventId: 'COMP401527', at: new Date().toISOString() }] },
      headers: { 'x-device-token': token },
    }),
    res,
  );
  res = makeRes();
  await device.handle(makeReq('GET', 'list', { headers: studentAuth }), res);
  assert.equal(res.payload.devices.length, 1);
  assert.equal(res.payload.devices[0].lastEvent.type, 'acked');

  // 11) 设备主动重配：旧令牌立即失效
  res = makeRes();
  await device.handle(makeReq('POST', 're-pair', { headers: { 'x-device-token': token } }), res);
  assert.equal(res.payload.status, 'pending');
  assert.match(res.payload.pairCode, /^[0-9]{6}$/);

  res = makeRes();
  await device.handle(makeReq('POST', 'poll', { body: { sinceSeq: 0 }, headers: { 'x-device-token': token } }), res);
  assert.equal(res.payload.code, 'DEVICE_UNPAIRED');

  fs.rmSync(root, { recursive: true, force: true });
});

console.log('\n通过 ' + passed + ' 项');
