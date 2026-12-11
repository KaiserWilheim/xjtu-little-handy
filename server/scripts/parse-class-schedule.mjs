#!/usr/bin/env node
/**
 * 从教务系统「我的课表」页面解析课程。
 *
 * 用法：
 *   node scripts/parse-class-schedule.mjs [输入的 html]
 *
 * 默认读取工作区里的 教学管理系统_files/index(1).html，
 * 输出 data/classSchedule.json（以课程编号为基本单位）。
 *
 * 说明：官方页面把「同一门课的不同周次」拆成多个 .mtt_arrange_item，
 * 这里会按 课程编号 + 星期 + 节次 + 地点 合并周次，避免重复。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 本地：<项目根>/server/scripts/ → 项目根是 server 的上一级。
// 服务器：/opt/xjtu-schedule-server/scripts/ → 服务器根就是 server 目录本身。
const PARENT_DIR = path.dirname(__dirname);
const PROJECT_ROOT =
  path.basename(PARENT_DIR) === 'server' ? path.resolve(PARENT_DIR, '..') : PARENT_DIR;
const SERVER_INPUT = path.join(PROJECT_ROOT, 'input', 'index.html');
const WORKSPACE_INPUT = path.resolve(
  PROJECT_ROOT,
  '..',
  '教学管理系统_files',
  'index(1).html',
);
const DEFAULT_INPUT = fs.existsSync(SERVER_INPUT) ? SERVER_INPUT : WORKSPACE_INPUT;
const DEFAULT_OUTPUT = path.join(PROJECT_ROOT, 'data', 'classSchedule.json');

const input = path.resolve(process.argv[2] || DEFAULT_INPUT);
const output = path.resolve(
  process.argv[3] || process.env.CLASS_SCHEDULE_OUTPUT || DEFAULT_OUTPUT,
);

if (!fs.existsSync(input)) {
  console.error(`找不到课表 HTML：${input}`);
  process.exit(1);
}

const html = fs.readFileSync(input, 'utf8');
const $ = cheerio.load(html);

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

function parseTeachers($item) {
  const names = $item
    .find('.mtt_item_jxbmc div')
    .map((_, el) => clean($(el).text()).replace(/[,，]$/, ''))
    .get()
    .filter(Boolean);
  return [...new Set(names)];
}

function parseItem($item, fallbackWeekday) {
  const code = clean($item.find('.mtt_item_kcmc a').first().text());
  if (!code) return null;

  const titleText = clean($item.find('.mtt_item_kcmc').text());
  const codeIndex = titleText.indexOf(code);
  const afterCode = codeIndex >= 0 ? titleText.slice(codeIndex + code.length) : titleText;
  const courseName = clean(afterCode.split(',')[0]).replace(/^【[^】]*】\s*/, '');
  if (!courseName) return null;

  const roomText = clean($item.find('.mtt_item_room').text());
  const parts = roomText
    .split(/[,，]/)
    .map((part) => clean(part))
    .filter(Boolean);

  const weekdayMatch = roomText.match(/星期\s*([1-7])/);
  const weekday = Number(weekdayMatch?.[1] || fallbackWeekday);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) return null;

  const periodMatch = roomText.match(/(\d+)\s*(?:-\s*(\d+))?\s*节/);
  if (!periodMatch) return null;
  const start = Number(periodMatch[1]);
  const end = Number(periodMatch[2] || periodMatch[1]);
  if (start < 1 || end < start || end > 20) return null;

  const periodIndex = parts.findIndex((part) => /^\d+\s*(?:-\s*\d+)?\s*节$/.test(part));
  const location = clean(periodIndex >= 0 ? parts[periodIndex + 1] : '') || '待定';

  const weeks = expandWeeks(roomText);
  if (weeks.length === 0) return null;

  return {
    code,
    name: courseName,
    teachers: parseTeachers($item),
    weekday,
    weeks,
    start,
    end,
    location,
  };
}

const rawItems = [];
$('.mtt_arrange_item').each((_, el) => {
  const $item = $(el);
  const fallbackWeekday = Number($item.closest('td[data-week]').attr('data-week') || 0);
  const parsed = parseItem($item, fallbackWeekday);
  if (parsed) rawItems.push(parsed);
});

const byCode = new Map();
for (const item of rawItems) {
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
      session.place === item.location,
  );
  if (existing) {
    existing.week = [...new Set([...existing.week, ...item.weeks])].sort((a, b) => a - b);
  } else {
    course.arrangements.push({
      day: item.weekday,
      week: item.weeks,
      start: item.start,
      end: item.end,
      place: item.location,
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

if (courses.length === 0) {
  console.error('没有解析到任何课程，请检查 HTML 是否为「我的课表」页面。');
  process.exit(2);
}

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(courses, null, 2)}\n`, 'utf8');

const sessionCount = courses.reduce((sum, course) => sum + course.arrangements.length, 0);
console.log(`解析完成：${courses.length} 门课程，${sessionCount} 条课程安排。`);
console.log(`输出：${output}`);
for (const course of courses) {
  console.log(`- ${course.id} ${course.name} / ${course.teacher}`);
}
