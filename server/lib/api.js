'use strict';

/**
 * Node-RED 后端逻辑。
 *
 * 这个文件由 settings.js 的 functionGlobalContext 注入到 function 节点中；
 * Node-RED 只负责 HTTP 入口，具体逻辑（登录态、抓取、解析、加密、同步）都在这里。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const cheerio = require('cheerio');

const { chinaDateKey, startAutoRefresh } = require('./auto-refresh');
const device = require('./device');

const ROOT = process.env.XJTU_SERVER_ROOT || '/opt/xjtu-schedule-server';
const DATA_DIR = path.join(ROOT, 'data');
const USERS_DIR = path.join(ROOT, 'users');
const TOKENS_FILE = path.join(ROOT, 'tokens.json');
const SECRET_FILE = path.join(ROOT, 'secret.key');

const JWXT_HOME = 'https://jwxt.xjtu.edu.cn/jwapp/sys/homeapp/home/index.html#/';
const JWXT_CURRENT_USER =
  'https://jwxt.xjtu.edu.cn/jwapp/sys/homeapp/api/home/currentUser.do';
const JWXT_TIMETABLE =
  'https://jwxt.xjtu.edu.cn/jwapp/sys/wdkb/*default/index.do?min=1';
const SSN_HOME = 'https://ssn.xjtu.edu.cn/cems/index/mobile/pay';
const SSN_ADDR = 'https://ssn.xjtu.edu.cn/cems/mobile/addr/list';
const SSN_ELECTRICITY =
  'https://ssn.xjtu.edu.cn/cems/mobile/meterAccount/electricity';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const POWER_THRESHOLD_DAYS = 10;
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;

// 同一个学号同一时间只能有一个刷新任务（手动或自动）。
const refreshLocks = new Map();

class ApiError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  const body = JSON.stringify(payload);
  // Node-RED 的 http-in 给的是 Express 的包装对象，不是裸 ServerResponse。
  if (typeof res.setHeader !== 'function' && typeof res.status === 'function') {
    res.status(status);
    if (typeof res.type === 'function') res.type('application/json');
    if (typeof res.set === 'function') res.set('Cache-Control', 'no-store');
    res.send(body);
    return;
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

async function readBody(req) {
  if (req.body !== undefined) {
    if (!req.body) return {};
    if (typeof req.body === 'string') {
      try {
        return JSON.parse(req.body);
      } catch {
        throw new ApiError(400, 'BAD_JSON', '请求体不是合法 JSON');
      }
    }
    return req.body;
  }

  if (req.readableEnded) return {};
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2 * 1024 * 1024) {
        reject(new ApiError(413, 'BODY_TOO_LARGE', '请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new ApiError(400, 'BAD_JSON', '请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeCookie(value) {
  const cookie = String(value || '').trim();
  if (!cookie) throw new ApiError(400, 'MISSING_COOKIE', '缺少登录 Cookie');
  if (/[\r\n]/.test(cookie)) throw new ApiError(400, 'BAD_COOKIE', 'Cookie 含有非法换行');
  if (cookie.length > 12000) throw new ApiError(400, 'COOKIE_TOO_LARGE', 'Cookie 太长');
  return cookie;
}

function clean(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function expandWeeks(text) {
  const weeks = new Set();
  const re = /(\d+)\s*(?:-\s*(\d+))?\s*周/g;
  let match;
  while ((match = re.exec(text))) {
    const from = Number(match[1]);
    const to = Number(match[2] || match[1]);
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > 30) continue;
    for (let week = from; week <= to; week += 1) weeks.add(week);
  }
  return [...weeks].sort((a, b) => a - b);
}

function parseTimetable(html) {
  const $ = cheerio.load(html);
  const items = [];

  $('.mtt_arrange_item').each((_, el) => {
    const $item = $(el);
    const code = clean($item.find('.mtt_item_kcmc a').first().text());
    if (!code) return;

    const titleText = clean($item.find('.mtt_item_kcmc').text());
    const codeIndex = titleText.indexOf(code);
    const afterCode = codeIndex >= 0 ? titleText.slice(codeIndex + code.length) : titleText;
    const name = clean(afterCode.split(',')[0]).replace(/^【[^】]*】\s*/, '');
    if (!name) return;

    const roomText = clean($item.find('.mtt_item_room').text());
    const weekdayMatch = roomText.match(/星期\s*([1-7])/);
    const weekday = Number(weekdayMatch?.[1] ?? 0);
    if (weekday < 1 || weekday > 7) return;

    const periodMatch = roomText.match(/(\d+)\s*(?:-\s*(\d+))?\s*节/);
    if (!periodMatch) return;
    const start = Number(periodMatch[1]);
    const end = Number(periodMatch[2] || periodMatch[1]);
    if (start < 1 || end < start || end > 20) return;

    const parts = roomText
      .split(/[,，]/)
      .map((part) => clean(part))
      .filter(Boolean);
    const periodIndex = parts.findIndex((part) => /^\d+\s*(?:-\s*\d+)?\s*节$/.test(part));
    const place = clean(periodIndex >= 0 ? parts[periodIndex + 1] : '') || '待定';

    const weeks = expandWeeks(roomText);
    if (!weeks.length) return;

    const teachers = $item
      .find('.mtt_item_jxbmc div')
      .map((__, teacherEl) => clean($(teacherEl).text()).replace(/[,，]$/, ''))
      .get()
      .filter(Boolean);

    items.push({ code, name, teachers, weekday, weeks, start, end, place });
  });

  const byCode = new Map();
  for (const item of items) {
    if (!byCode.has(item.code)) {
      byCode.set(item.code, {
        id: item.code,
        name: item.name,
        teacher: '',
        arrangements: [],
        _teachers: new Set(),
      });
    }
    const course = byCode.get(item.code);
    if (item.name.length > course.name.length) course.name = item.name;
    item.teachers.forEach((teacher) => course._teachers.add(teacher));

    const existing = course.arrangements.find(
      (session) =>
        session.day === item.weekday &&
        session.start === item.start &&
        session.end === item.end &&
        session.place === item.place,
    );
    if (existing) {
      existing.week = [...new Set([...existing.week, ...item.weeks])].sort((a, b) => a - b);
    } else {
      course.arrangements.push({
        day: item.weekday,
        week: item.weeks,
        start: item.start,
        end: item.end,
        place: item.place,
      });
    }
  }

  const courses = [...byCode.values()]
    .map((course) => ({
      id: course.id,
      name: course.name,
      teacher: [...course._teachers].join('、'),
      arrangements: course.arrangements.sort(
        (a, b) => a.day - b.day || a.start - b.start || a.end - b.end,
      ),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  if (!courses.length) {
    throw new ApiError(502, 'PARSE_EMPTY', '没有从课表页面解析到课程');
  }
  return courses;
}

function removeWeeksFromArrangement(arrangement, weeks) {
  const remove = new Set((weeks || []).map(Number));
  const remaining = arrangement.week.filter((week) => !remove.has(Number(week)));
  if (remaining.length === arrangement.week.length) return false;
  if (remaining.length) {
    arrangement.week = remaining.sort((a, b) => a - b);
    return true;
  }
  return 'empty';
}

function addArrangement(course, arrangement) {
  if (!arrangement.week.length) return;
  const same = course.arrangements.find(
    (item) =>
      item.day === arrangement.day &&
      item.start === arrangement.start &&
      item.end === arrangement.end &&
      item.place === arrangement.place,
  );
  if (same) {
    same.week = [...new Set([...same.week, ...arrangement.week])].sort((a, b) => a - b);
  } else {
    course.arrangements.push(arrangement);
  }
}

// 教务的 xskcb.do 只是原始课表；调课/停课/补课在 xsdkkc.do。
// TKLXDM: 01=调课, 02=停课, 03=补课。
function applyAdjustments(courses, adjustments) {
  if (!Array.isArray(adjustments) || !adjustments.length) return courses;
  for (const row of adjustments) {
    const course = courses.find((item) => item.id === clean(row.KCH));
    if (!course) continue;
    const type = clean(row.TKLXDM);
    const originalDay = Number(row.SKXQ) || null;
    const originalStart = Number(row.KSJC) || null;
    const originalEnd = Number(row.JSJC) || null;
    const originalPlace = clean(row.JASMC) || '';
    const originalWeeks = expandWeeks(row.ZCMC || '');

    if (type === '01' || type === '02') {
      const target =
        course.arrangements.find(
          (item) =>
            item.day === originalDay &&
            item.start === originalStart &&
            item.end === originalEnd &&
            (!originalPlace || item.place === originalPlace),
        ) ||
        course.arrangements.find(
          (item) =>
            item.day === originalDay &&
            item.start === originalStart &&
            item.end === originalEnd,
        );
      if (target) {
        const weeksToRemove = originalWeeks.length
          ? originalWeeks
          : expandWeeks(row.XZCMC || '');
        const result = removeWeeksFromArrangement(target, weeksToRemove);
        if (result === 'empty') {
          course.arrangements = course.arrangements.filter((item) => item !== target);
        }
      }
    }

    if (type === '01' || type === '03') {
      const newWeeks = expandWeeks(row.XZCMC || row.ZCMC || '');
      const newDay = Number(row.XSKXQ) || originalDay;
      const newStart = Number(row.XKSJC) || originalStart;
      const newEnd = Number(row.XJSJC) || originalEnd;
      const newPlace = clean(row.XJASMC) || originalPlace || '待定';
      if (newWeeks.length && newDay && newStart && newEnd) {
        addArrangement(course, {
          day: newDay,
          week: newWeeks,
          start: newStart,
          end: newEnd,
          place: newPlace,
        });
      }
    }
  }

  for (const course of courses) {
    course.arrangements.sort(
      (a, b) => a.day - b.day || a.start - b.start || a.end - b.end,
    );
  }
  return courses.filter((course) => course.arrangements.length > 0);
}

function parseApiSchedule(payload, adjustments = []) {
  const rows = payload?.datas?.xskcb?.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new ApiError(502, 'SCHEDULE_EMPTY', '教务课表接口没有返回课程');
  }

  const byCode = new Map();
  for (const row of rows) {
    const code = clean(row.KCH);
    const name = clean(row.KCM);
    if (!code || !name) continue;

    if (!byCode.has(code)) {
      byCode.set(code, {
        id: code,
        name,
        teacher: '',
        arrangements: [],
        _teachers: new Set(),
      });
    }
    const course = byCode.get(code);
    if (name.length > course.name.length) course.name = name;
    String(row.SKJS || '')
      .split(/[,，]/)
      .map((teacher) => clean(teacher))
      .filter(Boolean)
      .forEach((teacher) => course._teachers.add(teacher));

    // 教务 API 的 YPSJDD 形如：
    // 6周 星期三 1-4节 5-6043,7-9周 星期三 3-4节 5-2025
    const segments = String(row.YPSJDD || '')
      .split(/[,，]/)
      .map((segment) => clean(segment))
      .filter(Boolean);
    for (const segment of segments) {
      const match = segment.match(
        /^(.+?周)\s*星期\s*([一二三四五六日天1-7])\s*(\d+)\s*-\s*(\d+)\s*节\s*(.+)$/,
      );
      if (!match) continue;
      const weeks = expandWeeks(match[1]);
      if (!weeks.length) continue;
      const day =
        { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 }[match[2]] ||
        Number(match[2]);
      const start = Number(match[3]);
      const end = Number(match[4]);
      const place = clean(match[5]) || '待定';
      if (day < 1 || day > 7 || start < 1 || end < start || end > 20) continue;

      const existing = course.arrangements.find(
        (session) =>
          session.day === day &&
          session.start === start &&
          session.end === end &&
          session.place === place,
      );
      if (existing) {
        existing.week = [...new Set([...existing.week, ...weeks])].sort((a, b) => a - b);
      } else {
        course.arrangements.push({ day, week: weeks, start, end, place });
      }
    }
  }

  const courses = [...byCode.values()]
    .map((course) => ({
      id: course.id,
      name: course.name,
      teacher: [...course._teachers].join('、'),
      arrangements: course.arrangements.sort(
        (a, b) => a.day - b.day || a.start - b.start || a.end - b.end,
      ),
    }))
    .filter((course) => course.arrangements.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));

  if (!courses.length) {
    throw new ApiError(502, 'SCHEDULE_PARSE_EMPTY', '课表接口返回了数据，但没有解析出安排');
  }
  return applyAdjustments(courses, adjustments);
}

function safeStudentId(value) {
  const id = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) {
    throw new ApiError(500, 'BAD_STUDENT_ID', '教务返回了非法学号');
  }
  return id;
}

function userDir(studentId) {
  return path.join(USERS_DIR, safeStudentId(studentId));
}

function defaultModSchedule() {
  return { version: 1, updatedAt: new Date().toISOString(), changes: [] };
}

function defaultUserSchedule() {
  return { version: 1, updatedAt: new Date().toISOString(), events: [] };
}

function readJsonIfExists(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode });
  try {
    fs.chmodSync(file, mode);
  } catch {
    // Windows 上 chmod 可能不生效；服务器是 Linux。
  }
}

function hashJson(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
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

function targetHash(classSchedule, change) {
  const course = classSchedule.find((item) => item.id === change.courseCode);
  if (!course) return null;
  if (change.target === 'session' && change.match) {
    const session = (course.arrangements || []).find((item) =>
      sessionMatches(item, change.match),
    );
    return session ? hashJson(session) : null;
  }
  return hashJson(course);
}

/**
 * 冲突只检查“用户修改所基于的官方内容”是否已经变化。
 * 没有 baseHash 的旧修改不做自动判断，避免误删用户数据。
 */
function buildConflicts(classSchedule, modSchedule, officialUpdatedAt) {
  const changes = Array.isArray(modSchedule?.changes) ? modSchedule.changes : [];
  const conflicts = [];
  changes.forEach((change, index) => {
    if (!change?.courseCode || !change.baseHash) return;
    const currentHash = targetHash(classSchedule, change);
    if (!currentHash || currentHash === change.baseHash) return;
    conflicts.push({
      id: change.id || `change-${index}`,
      index,
      courseCode: change.courseCode,
      type: change.type,
      target: change.target || 'course',
      baseHash: change.baseHash,
      currentHash,
      modifiedAt: change.modifiedAt || change.updatedAt || null,
      officialUpdatedAt: officialUpdatedAt || null,
      change,
    });
  });
  return conflicts;
}

async function ensureUser(studentId, profile) {
  const dir = userDir(studentId);
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
  const modFile = path.join(dir, 'modSchedule.json');
  const userFile = path.join(dir, 'userShecdule.json');
  if (!fs.existsSync(modFile)) writeJson(modFile, defaultModSchedule());
  if (!fs.existsSync(userFile)) writeJson(userFile, defaultUserSchedule());
  return {
    dir,
    classFile: path.join(dir, 'classSchedule.json'),
    modFile,
    userFile,
    officialMetaFile: path.join(dir, 'officialMeta.json'),
    sessionFile: path.join(dir, 'session.json'),
    electricityFile: path.join(dir, 'electricity.json'),
    profile,
  };
}

function getSecretKey() {
  if (getSecretKey.key) return getSecretKey.key;
  fs.mkdirSync(ROOT, { recursive: true });
  let key;
  try {
    key = fs.readFileSync(SECRET_FILE);
  } catch {
    key = crypto.randomBytes(32);
    fs.writeFileSync(SECRET_FILE, key, { mode: 0o600 });
  }
  if (key.length !== 32) throw new Error('secret.key 必须是 32 字节');
  getSecretKey.key = key;
  return key;
}

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSecretKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString('base64')).join('.');
}

function decrypt(value) {
  const [ivB64, tagB64, dataB64] = String(value || '').split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('加密数据格式错误');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getSecretKey(),
    Buffer.from(ivB64, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

function readTokens() {
  return readJsonIfExists(TOKENS_FILE, {});
}

function writeTokens(tokens) {
  writeJson(TOKENS_FILE, tokens);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function issueToken(studentId, profile) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokens = readTokens();
  const now = Date.now();
  for (const [key, value] of Object.entries(tokens)) {
    if (!value || value.expiresAt <= now) delete tokens[key];
  }
  tokens[hashToken(token)] = {
    studentId: safeStudentId(studentId),
    name: profile?.name || '',
    expiresAt: now + TOKEN_TTL_MS,
  };
  writeTokens(tokens);
  return token;
}

function authStudent(req) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new ApiError(401, 'UNAUTHORIZED', '缺少登录 token');
  const tokens = readTokens();
  const entry = tokens[hashToken(match[1])];
  if (!entry) throw new ApiError(401, 'UNAUTHORIZED', '登录已失效');
  if (entry.expiresAt <= Date.now()) {
    delete tokens[hashToken(match[1])];
    writeTokens(tokens);
    throw new ApiError(401, 'TOKEN_EXPIRED', '登录已过期');
  }
  return entry;
}

function revokeToken(req) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return;
  const tokens = readTokens();
  delete tokens[hashToken(match[1])];
  writeTokens(tokens);
}

async function readSession(studentId) {
  const file = path.join(userDir(studentId), 'session.json');
  const value = readJsonIfExists(file, null);
  if (!value?.cookiesEnc) throw new ApiError(401, 'SESSION_MISSING', '服务器没有保存登录态');
  try {
    return {
      cookies: decrypt(value.cookiesEnc),
      name: value.name || '',
      studentId: value.studentId || studentId,
      semesterCode: value.semesterCode || '',
      // 这两个字段必须返回：/api/power/status 和 /api/electricity 依赖它们。
      // 之前漏掉会导致 resolveRoom 永远拿不到房间，接口恒返回 409。
      roomId: value.roomId ? String(value.roomId) : '',
      roomName: clean(value.roomName),
      updatedAt: value.updatedAt,
    };
  } catch {
    throw new ApiError(401, 'SESSION_BROKEN', '服务器登录态损坏，请重新登录');
  }
}

async function requestWithCookies(url, cookies, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let currentUrl = url;
  let method = options.method || 'GET';
  let body = options.body;
  try {
    for (let redirectCount = 0; redirectCount < 6; redirectCount += 1) {
      const response = await fetch(currentUrl, {
        method,
        body,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/json,application/xhtml+xml',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          ...(options.headers || {}),
          Cookie: cookies,
        },
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location') || '';
        const nextUrl = new URL(location, currentUrl).toString();
        const host = new URL(nextUrl).hostname;
        if (host === 'login.xjtu.edu.cn' || /\/cas\/login/i.test(nextUrl)) {
          throw new ApiError(401, 'SESSION_EXPIRED', '学校登录态已过期，请重新登录');
        }
        // SSN 正常会先跳到 org.xjtu.edu.cn 的 OAuth 入口，再带 code 回到 ssn；
        // 这些同校重定向要跟随，只有跳到统一认证登录页才判定为失效。
        if (
          host.endsWith('.xjtu.edu.cn') ||
          host === 'xjtu.edu.cn'
        ) {
          currentUrl = nextUrl;
          continue;
        }
        throw new ApiError(502, 'UNEXPECTED_REDIRECT', `学校返回了外部重定向：${nextUrl}`);
      }

      if (response.status === 401 || response.status === 403) {
        throw new ApiError(401, 'SESSION_EXPIRED', '学校登录态已过期，请重新登录');
      }
      if (!response.ok) {
        throw new ApiError(502, 'UPSTREAM_ERROR', `学校接口返回 HTTP ${response.status}`);
      }
      return await response.text();
    }
    throw new ApiError(502, 'TOO_MANY_REDIRECTS', '学校返回了过多重定向');
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error?.name === 'AbortError') {
      throw new ApiError(504, 'UPSTREAM_TIMEOUT', '连接学校服务器超时');
    }
    throw new ApiError(502, 'UPSTREAM_FAILED', error.message || '连接学校服务器失败');
  } finally {
    clearTimeout(timer);
  }
}

function fetchWithCookies(url, cookies) {
  return requestWithCookies(url, cookies);
}

async function fetchCurrentUser(cookies) {
  const text = await fetchWithCookies(JWXT_CURRENT_USER, cookies);
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ApiError(502, 'CURRENT_USER_BAD_JSON', '教务用户信息不是 JSON');
  }
  const data = payload?.datas;
  if (!data?.userId) {
    throw new ApiError(401, 'CURRENT_USER_EMPTY', '教务没有返回用户信息，Cookie 可能无效');
  }
  return {
    studentId: safeStudentId(data.userId),
    name: clean(data.userName) || String(data.userId),
    semester: data.welcomeInfo?.xnxqmc || '',
    semesterCode: clean(data.welcomeInfo?.xnxqdm) || '',
    week: Number(data.welcomeInfo?.classWeek) || null,
  };
}

async function fetchAdjustments(cookies, semesterCode) {
  const body = new URLSearchParams({
    XNXQDM: semesterCode || '',
    '*order': '-SQSJ',
  }).toString();
  const text = await requestWithCookies(
    'https://jwxt.xjtu.edu.cn/jwapp/sys/wdkb/modules/xskcb/xsdkkc.do',
    cookies,
    {
      method: 'POST',
      body,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: JWXT_TIMETABLE,
      },
    },
  );
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ApiError(401, 'TIMETABLE_LOGIN_REQUIRED', '调课信息接口要求重新登录');
  }
  if (String(payload?.code) !== '0') {
    throw new ApiError(401, 'TIMETABLE_LOGIN_REQUIRED', '调课信息接口要求重新登录');
  }
  return Array.isArray(payload?.datas?.xsdkkc?.rows) ? payload.datas.xsdkkc.rows : [];
}

async function fetchOfficialData(cookies, semesterCode) {
  const body = new URLSearchParams({ XNXQDM: semesterCode || '' }).toString();
  const text = await requestWithCookies(
    'https://jwxt.xjtu.edu.cn/jwapp/sys/wdkb/modules/xskcb/xskcb.do',
    cookies,
    {
      method: 'POST',
      body,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: JWXT_TIMETABLE,
      },
    },
  );
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ApiError(401, 'TIMETABLE_LOGIN_REQUIRED', '课表接口要求重新登录');
  }
  if (String(payload?.code) !== '0') {
    throw new ApiError(401, 'TIMETABLE_LOGIN_REQUIRED', '课表接口要求重新登录');
  }
  const adjustments = await fetchAdjustments(cookies, semesterCode);
  return {
    payload,
    adjustments,
    // 调课信息也必须进入 hash，否则刷新时只比课表会漏掉教室/时间变化。
    sourceHash: hashJson({ timetable: payload, adjustments }),
  };
}

async function fetchOfficialSchedule(cookies, semesterCode) {
  const { payload, adjustments, sourceHash } = await fetchOfficialData(
    cookies,
    semesterCode,
  );
  return { classSchedule: parseApiSchedule(payload, adjustments), sourceHash };
}

const ROOM_CACHE_TTL_MS = 10 * 60 * 1000;
let roomRegionCache = { at: 0, leaves: [] };

function relayHeaders() {
  return {
    'Content-Type': 'application/json',
    ...(process.env.SSN_RELAY_TOKEN
      ? { 'X-Relay-Token': process.env.SSN_RELAY_TOKEN }
      : {}),
  };
}

function relayBase() {
  const url = String(process.env.SSN_RELAY_URL || '').replace(/\/$/, '');
  if (!url) {
    throw new ApiError(503, 'RELAY_NOT_CONFIGURED', '服务器没有配置 SSN 中转站');
  }
  return url;
}

async function relayRequest(path, cookies) {
  const response = await fetch(`${relayBase()}${path}`, {
    method: 'POST',
    headers: relayHeaders(),
    body: JSON.stringify({ cookies }),
  });
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ApiError(502, 'RELAY_BAD_JSON', '中转站返回的不是 JSON');
  }
  if (!response.ok || payload?.code !== 0) {
    const message = payload?.msg || payload?.message || `中转站请求失败（HTTP ${response.status}）`;
    throw new ApiError(
      response.status === 401 ? 401 : 502,
      response.status === 401 ? 'SSN_LOGIN_REQUIRED' : 'RELAY_UPSTREAM_FAILED',
      message,
    );
  }
  return payload;
}

function padRoomPart(value) {
  const number = Number(value);
  return Number.isFinite(number) ? String(number).padStart(2, '0') : '';
}

function canonicalRoomKey(value) {
  const text = clean(value).toUpperCase();
  const building = text.match(/\b([A-Z]\d{2})\b/)?.[1] || text.match(/([A-Z]\d{2})/)?.[1];
  if (!building) return '';

  const compact = text.replace(/[^A-Z0-9]/g, '');
  const at = compact.indexOf(building);
  const rest = at >= 0 ? compact.slice(at + building.length) : '';
  if (/^\d{6,}$/.test(rest)) return `${building}${rest}`;

  const unit = text.match(/(\d+)\s*单元/)?.[1];
  const floor = text.match(/(\d+)\s*层/)?.[1];
  const household = text.match(/(\d+)\s*户/)?.[1];
  const room = /共享厅/.test(text)
    ? '0'
    : text.match(/(\d+)\s*号寝室/)?.[1];
  if (!unit || !floor || !household || room === undefined || room === '') return '';
  return `${building}${padRoomPart(unit)}${padRoomPart(floor)}${padRoomPart(household)}${room}`;
}

function roomKeyFromPath(path) {
  const building = String(path?.[1] || '').toUpperCase().match(/([A-Z]\d{2})/)?.[1];
  const unit = String(path?.[2] || '').match(/(\d+)\s*单元/)?.[1];
  const floor = String(path?.[3] || '').match(/(\d+)\s*层/)?.[1];
  const household = String(path?.[4] || '').match(/(\d+)\s*户/)?.[1];
  const roomText = String(path?.[5] || '');
  const room = /共享厅/.test(roomText) ? '0' : roomText.match(/(\d+)\s*号寝室/)?.[1];
  if (!building || !unit || !floor || !household || room === undefined || room === '') {
    return '';
  }
  return `${building}${padRoomPart(unit)}${padRoomPart(floor)}${padRoomPart(household)}${room}`;
}

function flattenRoomTree(nodes, path = [], out = []) {
  for (const node of Array.isArray(nodes) ? nodes : []) {
    const nextPath = [...path, clean(node?.name)];
    if (Array.isArray(node?.children) && node.children.length) {
      flattenRoomTree(node.children, nextPath, out);
    } else if (node?.value !== undefined && node?.value !== null) {
      out.push({ path: nextPath, value: String(node.value), key: roomKeyFromPath(nextPath) });
    }
  }
  return out;
}

async function getRoomLeaves(cookies) {
  const now = Date.now();
  if (roomRegionCache.leaves.length && now - roomRegionCache.at < ROOM_CACHE_TTL_MS) {
    return roomRegionCache.leaves;
  }
  const payload = await relayRequest('/region', cookies);
  const leaves = flattenRoomTree(payload?.data);
  roomRegionCache = { at: now, leaves };
  return leaves;
}

function formatShortRoomName(value) {
  const key = canonicalRoomKey(value);
  if (!/^[A-Z]\d{2}\d{6,8}$/.test(key)) return '';
  const building = key.slice(0, 3);
  const rest = key.slice(3);
  if (rest.length < 6) return '';
  const unit = rest.slice(0, 2);
  const floor = rest.slice(2, 4);
  const household = rest.slice(4, 6);
  const room = /共享厅/.test(String(value || '')) ? '共享厅' : rest.slice(6);
  return `${building}-${unit}${floor}${household}-${room}`;
}

async function resolveRoom(cookies, roomIdOverride = '', roomNameOverride = '') {
  // App 在 SSN 页面里捕获到的 roomId 是学校页面实际在用的房间，优先使用。
  if (roomIdOverride) {
    return {
      roomId: String(roomIdOverride),
      roomName: clean(roomNameOverride) || `房间 ${roomIdOverride}`,
      roomShort: formatShortRoomName(roomNameOverride),
    };
  }
  // 手机 WebView 可能只能从页面文字/短号里拿到房间名，拿不到 roomId。
  // 先按交大的房间短号规则在区域树里精确匹配，避免依赖已废弃的 addr/list。
  const roomName = clean(roomNameOverride);
  if (roomName) {
    const key = canonicalRoomKey(roomName);
    if (key) {
      try {
        const leaves = await getRoomLeaves(cookies);
        const hit = leaves.find((item) => item.key === key);
        if (hit?.value) {
          return {
            roomId: String(hit.value),
            roomName: clean(hit.path.join(' ')),
            roomShort: formatShortRoomName(hit.path.join(' ')) || formatShortRoomName(key),
          };
        }
      } catch {
        // Region tree may be unavailable; fall through to the official addr list.
      }
    }
  }

  // 否则以学校 SSN 当前选中的缴费地址为准，不再让用户在本 App 里手填房间。
  const rooms = await relayRequest('/rooms', cookies).catch((error) => {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, 'SSN_ROOMS_FAILED', '读取学校缴费地址失败');
  });
  const list = Array.isArray(rooms?.data) ? rooms.data : [];
  const first = list.find((item) => /寝室/.test(String(item.roomName || ''))) || list[0];
  if (first?.roomId) {
    return {
      roomId: String(first.roomId),
      roomName: clean(first.roomName),
      roomShort: formatShortRoomName(first.roomName),
    };
  }

  throw new ApiError(
    409,
    'SSN_ROOM_NOT_FOUND',
    '学校 SSN 还没有选中缴费地址。请先在官网选择寝室，再回到这里点“重新抓取并同步”。',
  );
}

function toPowerHistory(readings) {
  return (Array.isArray(readings) ? readings : [])
    .filter((item) => item?.at && Number.isFinite(Number(item.balance)))
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
    .slice(-8)
    .map((item) => ({ at: item.at, balance: Number(item.balance) }));
}

function predictElectricity(readings, balance, roomId, roomName, now) {
  const dayMs = 24 * 60 * 60 * 1000;
  const sorted = (Array.isArray(readings) ? readings : [])
    .filter((item) => Number.isFinite(Number(item?.balance)) && item?.at)
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  let records = sorted;
  const last = records[records.length - 1];
  if (last && balance > Number(last.balance) + 1) {
    // Recharge step: old readings describe the pre-recharge regime.
    records = [];
  }

  const duplicate =
    last &&
    Math.abs(balance - Number(last.balance)) < 0.005 &&
    now.getTime() - new Date(last.at).getTime() <= 30 * 60 * 1000;
  if (!duplicate) {
    while (records.length >= 8) {
      const recent = records.filter(
        (item) => now.getTime() - new Date(item.at).getTime() <= 30 * 60 * 1000,
      );
      if (recent.length) {
        records = records.filter(
          (item) => now.getTime() - new Date(item.at).getTime() > 30 * 60 * 1000,
        );
      } else {
        records = records.slice(1);
      }
    }
    records.push({
      at: now.toISOString(),
      balance,
      roomId: String(roomId),
      roomName,
    });
  }

  records = records.slice(-8);
  let dailyUsage = 0.5;
  if (records.length >= 2) {
    const origin = new Date(records[0].at).getTime();
    const points = records.map((item) => ({
      x: (new Date(item.at).getTime() - origin) / dayMs,
      y: Number(item.balance),
    }));
    const count = points.length;
    const meanX = points.reduce((sum, point) => sum + point.x, 0) / count;
    const meanY = points.reduce((sum, point) => sum + point.y, 0) / count;
    let numerator = 0;
    let denominator = 0;
    for (const point of points) {
      numerator += (point.x - meanX) * (point.y - meanY);
      denominator += (point.x - meanX) ** 2;
    }
    const slope = denominator > 0 ? numerator / denominator : 0;
    if (slope < -0.001) {
      dailyUsage = Math.min(-slope, 50);
    }
  }

  dailyUsage = Math.max(dailyUsage, 0.01);
  const daysLeft = balance > 0 ? balance / dailyUsage : 0;
  const depletionAt = new Date(now.getTime() + daysLeft * dayMs);
  return {
    readings: records,
    dailyUsage: Number(dailyUsage.toFixed(4)),
    daysLeft: Number(daysLeft.toFixed(2)),
    depletionDate: depletionAt.toISOString(),
    isLow: daysLeft <= POWER_THRESHOLD_DAYS,
  };
}

async function fetchElectricity(cookies, studentId, roomIdOverride = '', roomNameOverride = '') {
  const user = await ensureUser(studentId, null);
  const history = readJsonIfExists(user.electricityFile, { readings: [] });
  let room;
  try {
    room = await resolveRoom(cookies, roomIdOverride, roomNameOverride);
  } catch (error) {
    // 官网 addr/list 可能为空；如果之前成功读过电费，用最近一次的房间兜底，
    // 避免明明有房间却对用户报“尚未选择缴费地址”。
    const last = Array.isArray(history.readings)
      ? history.readings[history.readings.length - 1]
      : null;
    if (error instanceof ApiError && error.code === 'SSN_ROOM_NOT_FOUND' && last?.roomId) {
      room = {
        roomId: String(last.roomId),
        roomName: clean(last.roomName),
        roomShort: formatShortRoomName(last.roomName),
      };
    } else {
      throw error;
    }
  }
  if (!room?.roomId) {
    throw new ApiError(
      409,
      'SSN_NO_ROOM',
      '电费账号还没有绑定宿舍房间，请先在 SSN 中绑定一次，或提供 roomId',
    );
  }
  let electricityPayload;
  const relayUrl = process.env.SSN_RELAY_URL;
  if (relayUrl) {
    const relayRes = await fetch(`${relayUrl.replace(/\/$/, '')}/electricity`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.SSN_RELAY_TOKEN ? { 'X-Relay-Token': process.env.SSN_RELAY_TOKEN } : {}),
      },
      body: JSON.stringify({ cookies, roomId: String(room.roomId) }),
    });
    const relayText = await relayRes.text();
    try {
      electricityPayload = JSON.parse(relayText);
    } catch {
      throw new ApiError(502, 'RELAY_BAD_JSON', '中转站返回的不是 JSON');
    }
    if (!relayRes.ok || electricityPayload?.code !== 0) {
      throw new ApiError(
        502,
        'RELAY_UPSTREAM_FAILED',
        electricityPayload?.msg || `中转站请求失败（HTTP ${relayRes.status}）`,
      );
    }
  } else {
    const electricityText = await fetchWithCookies(
      `${SSN_ELECTRICITY}?roomId=${encodeURIComponent(room.roomId)}`,
      cookies,
    );
    try {
      electricityPayload = JSON.parse(electricityText);
    } catch {
      throw new ApiError(502, 'SSN_ELECTRICITY_BAD_JSON', '电费接口不是 JSON');
    }
  }
  const balance = Number(electricityPayload?.data);
  if (!Number.isFinite(balance)) {
    throw new ApiError(502, 'SSN_BALANCE_INVALID', '电费余额格式异常');
  }

  const now = new Date();
  const roomId = String(room.roomId);
  const roomName = clean(room.roomName);
  const roomShort = clean(room.roomShort) || formatShortRoomName(roomName);
  const previousReadings = Array.isArray(history.readings)
    ? history.readings.filter(
        (item) =>
          String(item.roomId || '') === roomId ||
          (roomName && clean(item.roomName) === roomName),
      )
    : [];
  const prediction = predictElectricity(previousReadings, balance, roomId, roomName, now);
  writeJson(user.electricityFile, {
    readings: prediction.readings,
    updatedAt: now.toISOString(),
  });

  return {
    ok: true,
    balance,
    currency: 'CNY',
    roomId,
    roomName,
    roomShort,
    dailyUsage: prediction.dailyUsage,
    daysLeft: prediction.daysLeft,
    depletionDate: prediction.depletionDate,
    isLow: prediction.isLow,
    thresholdDays: POWER_THRESHOLD_DAYS,
    source: 'ssn',
    history: toPowerHistory(prediction.readings),
    fetchedAt: now.toISOString(),
  };
}

async function readBundle(studentId) {
  const user = await ensureUser(studentId, null);
  const classSchedule = readJsonIfExists(user.classFile, []);
  const modSchedule = readJsonIfExists(user.modFile, defaultModSchedule());
  const userSchedule = readJsonIfExists(user.userFile, defaultUserSchedule());
  const officialMeta = readJsonIfExists(user.officialMetaFile, {});
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    officialUpdatedAt: officialMeta.officialUpdatedAt || null,
    sourceHash: officialMeta.sourceHash || null,
    classSchedule,
    modSchedule,
    userSchedule,
    conflicts: buildConflicts(
      classSchedule,
      modSchedule,
      officialMeta.officialUpdatedAt || null,
    ),
  };
}

async function saveSession(studentId, profile, cookies, room = {}) {
  const user = await ensureUser(studentId, profile);
  writeJson(user.sessionFile, {
    version: 1,
    studentId,
    name: profile?.name || '',
    semesterCode: profile?.semesterCode || '',
    roomId: room.roomId ? String(room.roomId) : '',
    roomName: clean(room.roomName),
    cookiesEnc: encrypt(cookies),
    updatedAt: new Date().toISOString(),
  });
}

async function handleLogin(req, res) {
  const body = await readBody(req);
  const cookies = normalizeCookie(body.cookies);
  const bodyRoomId = clean(body.roomId);
  const bodyRoomName = clean(body.roomName);
  const profile = await fetchCurrentUser(cookies);
  const user = await ensureUser(profile.studentId, profile);
  // 普通登录（只带 cookies）不应清空上一次在电费官网选好的房间。
  const previousSession = readJsonIfExists(user.sessionFile, {});
  const roomId = bodyRoomId || clean(previousSession.roomId);
  const roomName = bodyRoomName || clean(previousSession.roomName);

  const cachedClasses = readJsonIfExists(user.classFile, []);
  const previousMeta = readJsonIfExists(user.officialMetaFile, {});
  const { payload, adjustments, sourceHash } = await fetchOfficialData(
    cookies,
    profile.semesterCode,
  );

  let classSchedule = cachedClasses;
  let officialUpdatedAt = previousMeta.officialUpdatedAt || null;
  if (
    sourceHash !== previousMeta.sourceHash ||
    !Array.isArray(cachedClasses) ||
    cachedClasses.length === 0
  ) {
    classSchedule = parseApiSchedule(payload, adjustments);
    officialUpdatedAt = new Date().toISOString();
    writeJson(user.classFile, classSchedule);
    writeJson(user.officialMetaFile, {
      sourceHash,
      officialUpdatedAt,
    });
  }

  await saveSession(profile.studentId, profile, cookies, { roomId, roomName });

  const token = await issueToken(profile.studentId, profile);
  const bundle = await readBundle(profile.studentId);
  sendJson(res, 200, { ok: true, token, profile, bundle });
}

async function handleSession(req, res) {
  const entry = authStudent(req);
  const session = await readSession(entry.studentId);
  sendJson(res, 200, {
    ok: true,
    user: {
      name: session.name || entry.name || '',
      studentId: entry.studentId,
    },
    serverTime: new Date().toISOString(),
  });
}

async function handleLogout(req, res) {
  revokeToken(req);
  sendJson(res, 200, { ok: true });
}

async function listStudentIds() {
  try {
    const entries = await fs.promises.readdir(USERS_DIR, { withFileTypes: true });
    return entries
      .filter(
        (entry) =>
          entry.isDirectory() && /^[A-Za-z0-9_-]{1,32}$/.test(entry.name),
      )
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * 供手动刷新和每日自动队列共用的单用户刷新。
 *
 * auto 模式吞掉刷新错误并返回结构化结果，避免一个用户失败中断整条队列；
 * manual 模式保持原来的语义：401 交给上层让 App 重新登录，其他错误供
 * handleSchedule 转成 bundle.refresh.error。
 */
async function refreshStudentSchedule(studentId, { source = 'manual' } = {}) {
  const key = safeStudentId(studentId);
  if (refreshLocks.has(key)) {
    if (source === 'auto') {
      return { status: 'skipped', reason: 'refresh_in_progress', retryable: false };
    }
    throw new ApiError(409, 'REFRESH_IN_PROGRESS', '课表正在刷新，请稍后再试');
  }

  const task = (async () => {
    const session = await readSession(key);
    const user = await ensureUser(key, null);
    const previousMeta = readJsonIfExists(user.officialMetaFile, {});

    // 进程在窗口中途重启时，已经自动刷新过的用户今天不再重复请求。
    if (source === 'auto' && previousMeta.lastAutoRefreshAt) {
      const lastAutoMs = Date.parse(previousMeta.lastAutoRefreshAt) || 0;
      if (lastAutoMs && chinaDateKey(lastAutoMs) === chinaDateKey(Date.now())) {
        return { status: 'skipped', reason: 'already_refreshed_today' };
      }
    }

    let semesterCode = session.semesterCode;
    if (!semesterCode) {
      const profile = await fetchCurrentUser(session.cookies);
      semesterCode = profile.semesterCode;
      await saveSession(key, profile, session.cookies, {
        roomId: session.roomId,
        roomName: session.roomName,
      });
    }

    const cachedClasses = readJsonIfExists(user.classFile, []);
    const { payload, adjustments, sourceHash } = await fetchOfficialData(
      session.cookies,
      semesterCode,
    );
    const nowIso = new Date().toISOString();
    const changed =
      sourceHash !== previousMeta.sourceHash ||
      !Array.isArray(cachedClasses) ||
      cachedClasses.length === 0;

    if (changed) {
      const classSchedule = parseApiSchedule(payload, adjustments);
      const meta = {
        ...previousMeta,
        sourceHash,
        officialUpdatedAt: nowIso,
      };
      if (source === 'manual') {
        meta.manualRefreshAt = nowIso;
      } else {
        meta.lastAutoRefreshAt = nowIso;
        meta.lastAutoRefreshStatus = 'refreshed';
      }
      writeJson(user.classFile, classSchedule);
      writeJson(user.officialMetaFile, meta);
      return {
        status: 'refreshed',
        refreshedAt: nowIso,
        officialUpdatedAt: nowIso,
        sourceHash,
      };
    }

    const meta = { ...previousMeta };
    if (source === 'manual') {
      meta.manualRefreshAt = nowIso;
    } else {
      meta.lastAutoRefreshAt = nowIso;
      meta.lastAutoRefreshStatus = 'unchanged';
    }
    writeJson(user.officialMetaFile, meta);
    return {
      status: 'unchanged',
      refreshedAt: nowIso,
      officialUpdatedAt: previousMeta.officialUpdatedAt || null,
      sourceHash,
    };
  })();

  refreshLocks.set(key, task);
  try {
    return await task;
  } catch (error) {
    if (source === 'auto') {
      if (error instanceof ApiError && error.status === 401) {
        return {
          status: 'session_expired',
          retryable: false,
          code: error.code,
          message: error.message,
        };
      }
      const status = error instanceof ApiError ? error.status : 0;
      const code = error?.code || 'AUTO_REFRESH_FAILED';
      const retryable =
        status === 429 ||
        status >= 500 ||
        !(error instanceof ApiError) ||
        /TIMEOUT|UPSTREAM|NETWORK|FETCH/i.test(code);
      return {
        status: 'failed',
        retryable,
        code,
        message: error instanceof Error ? error.message : String(error),
      };
    }
    throw error;
  } finally {
    refreshLocks.delete(key);
  }
}

async function handleSchedule(req, res) {
  const entry = authStudent(req);
  const session = await readSession(entry.studentId);
  const url = new URL(req.url, 'http://localhost');
  const requested = url.searchParams.get('refresh') === '1';
  const user = await ensureUser(entry.studentId, null);
  const previousMeta = readJsonIfExists(user.officialMetaFile, {});
  const now = Date.now();
  const lastManual = Date.parse(previousMeta.manualRefreshAt) || 0;
  const cooldownMs = 60 * 1000;
  let refresh = { requested, cooldown: false };

  if (requested && lastManual && now - lastManual < cooldownMs) {
    refresh = {
      requested: true,
      cooldown: true,
      retryAfterMs: cooldownMs - (now - lastManual),
      nextAllowedAt: new Date(lastManual + cooldownMs).toISOString(),
    };
  } else if (requested) {
    try {
      const result = await refreshStudentSchedule(entry.studentId, {
        source: 'manual',
      });
      refresh = {
        requested: true,
        cooldown: false,
        refreshedAt: result.refreshedAt,
      };
      // 只有在服务器还没有房间时才用官网 addr/list 兜底；已经由 WebView
      // 捕获到的房间优先，避免把用户实际选中的房间覆盖成列表第一条。
      const refreshedSession = await readSession(entry.studentId);
      if (!refreshedSession.roomId) {
        try {
          const officialRoom = await resolveRoom(refreshedSession.cookies, '', '');
          if (officialRoom?.roomId) {
            await saveSession(
              entry.studentId,
              {
                name: refreshedSession.name,
                semesterCode: refreshedSession.semesterCode,
              },
              refreshedSession.cookies,
              officialRoom,
            );
          }
        } catch {
          // 官网暂时读不到房间不影响课表刷新。
        }
      }
    } catch (error) {
      // Cookie 失效必须让 App 重新登录；网络/学校临时错误则退回已缓存课表。
      if (error instanceof ApiError && error.status === 401) throw error;
      refresh = {
        requested: true,
        cooldown: false,
        error: error instanceof Error ? error.message : '重新抓取失败',
      };
    }
  }

  const bundle = await readBundle(entry.studentId);
  bundle.refresh = refresh;
  sendJson(res, 200, { ok: true, bundle });
}

async function handleSync(req, res) {
  const entry = authStudent(req);
  const body = await readBody(req);
  const user = await ensureUser(entry.studentId, null);

  if (body.modSchedule) {
    if (!Array.isArray(body.modSchedule.changes)) {
      throw new ApiError(400, 'BAD_MOD_SCHEDULE', 'modSchedule.changes 必须是数组');
    }
    writeJson(user.modFile, {
      ...body.modSchedule,
      version: Number(body.modSchedule.version) || 1,
      updatedAt: new Date().toISOString(),
    });
  }

  if (body.userSchedule) {
    if (!Array.isArray(body.userSchedule.events)) {
      throw new ApiError(400, 'BAD_USER_SCHEDULE', 'userSchedule.events 必须是数组');
    }
    writeJson(user.userFile, {
      ...body.userSchedule,
      version: Number(body.userSchedule.version) || 1,
      updatedAt: new Date().toISOString(),
    });
  }

  // 官方课表以服务器为准；只有服务器还没有课表时才接受客户端上传。
  const existingClass = readJsonIfExists(user.classFile, null);
  if (!existingClass && Array.isArray(body.classSchedule) && body.classSchedule.length) {
    writeJson(user.classFile, body.classSchedule);
  }

  sendJson(res, 200, { ok: true, bundle: await readBundle(entry.studentId) });
}

function roomOverridesFromRequest(req) {
  const url = new URL(req.url, 'http://localhost');
  return {
    roomId: clean(url.searchParams.get('roomId')),
    roomName: clean(url.searchParams.get('roomName')),
  };
}

async function handleElectricity(req, res) {
  const entry = authStudent(req);
  const session = await readSession(entry.studentId);
  const override = roomOverridesFromRequest(req);
  sendJson(
    res,
    200,
    await fetchElectricity(
      session.cookies,
      entry.studentId,
      override.roomId || session.roomId,
      override.roomName || session.roomName,
    ),
  );
}

async function handlePowerStatus(req, res) {
  const entry = authStudent(req);
  const session = await readSession(entry.studentId);
  const override = roomOverridesFromRequest(req);
  sendJson(
    res,
    200,
    await fetchElectricity(
      session.cookies,
      entry.studentId,
      override.roomId || session.roomId,
      override.roomName || session.roomName,
    ),
  );
}

function handleAppLatest(req, res) {
  sendJson(res, 200, {
    ok: true,
    version: process.env.APP_LATEST_VERSION || '0.3.4',
    url: process.env.APP_UPDATE_URL || '',
    notes: process.env.APP_UPDATE_NOTES || '',
    // 供客户端显示下载体积、校验下载是否完整。
    size: Number(process.env.APP_LATEST_SIZE) || 0,
    sha256: process.env.APP_LATEST_SHA256 || '',
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  try {
    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {});
      return;
    }
    // 桌面提醒器（树莓派）设备接口，逻辑都在 lib/device.js。
    if (pathname.startsWith('/api/device/')) {
      await device.handle(req, res);
      return;
    }
    if (pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'xjtu-schedule-server',
        version: '0.4.0',
        time: new Date().toISOString(),
      });
      return;
    }
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      await handleLogin(req, res);
      return;
    }
    if (pathname === '/api/auth/session' && req.method === 'GET') {
      await handleSession(req, res);
      return;
    }
    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      await handleLogout(req, res);
      return;
    }
    if (pathname === '/api/schedule' && req.method === 'GET') {
      await handleSchedule(req, res);
      return;
    }
    if (pathname === '/api/sync' && req.method === 'POST') {
      await handleSync(req, res);
      return;
    }
    if (pathname === '/api/electricity' && req.method === 'GET') {
      await handleElectricity(req, res);
      return;
    }
    if (pathname === '/api/power/status' && req.method === 'GET') {
      await handlePowerStatus(req, res);
      return;
    }
    if (pathname === '/api/app/latest' && req.method === 'GET') {
      handleAppLatest(req, res);
      return;
    }
    sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: '接口不存在' });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const code = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
    const message =
      error instanceof ApiError ? error.message : '服务器内部错误，请查看 Node-RED 日志';
    if (status >= 500) console.error('[xjtu-schedule]', error);
    sendJson(res, status, { ok: false, code, message });
  }
}

// 设备接口的依赖注入：传函数而不是 require api.js，避免循环依赖。
device.configure({
  rootDir: ROOT,
  readBundle,
  readSession,
  authStudent,
  refreshStudentSchedule,
  predictElectricity,
  encrypt,
  decrypt,
  userDir,
});

module.exports = {
  handle,
  // 导出给测试/脚本用，Node-RED 只使用 handle。
  parseTimetable,
  parseApiSchedule,
  fetchOfficialData,
  applyAdjustments,
  predictElectricity,
  toPowerHistory,
  resolveRoom,
  canonicalRoomKey,
  getRoomLeaves,
  encrypt,
  decrypt,
  listStudentIds,
  refreshStudentSchedule,
  device,
};

// Node-RED 可能因为 reload 重复加载 settings.js；用全局句柄避免多个定时器。
if (!globalThis.__xjtuAutoRefreshHandle) {
  globalThis.__xjtuAutoRefreshHandle = startAutoRefresh({
    listStudentIds,
    refreshStudent: refreshStudentSchedule,
    stateFile: path.join(DATA_DIR, 'auto-refresh-state.json'),
    logger: console,
  });
}
