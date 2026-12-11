#!/usr/bin/env node
/**
 * 把三份课表 JSON 合并成 App 一次拉取的 bundle。
 *
 * 本地默认：
 *   node server/scripts/build-bundle.mjs
 *   → <项目根>/data/bundle.json
 *
 * 服务器：
 *   node server/scripts/build-bundle.mjs /opt/xjtu-schedule-server/data
 *   → /opt/xjtu-schedule-server/data/bundle.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PARENT_DIR = path.dirname(__dirname);
const PROJECT_ROOT =
  path.basename(PARENT_DIR) === 'server' ? path.resolve(PARENT_DIR, '..') : PARENT_DIR;

const dataDir = path.resolve(process.argv[2] || path.join(PROJECT_ROOT, 'data'));
const output = path.resolve(process.argv[3] || path.join(dataDir, 'bundle.json'));

const readJson = (name) => {
  const file = path.join(dataDir, name);
  if (!fs.existsSync(file)) {
    throw new Error(`找不到 ${file}`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};

const classSchedule = readJson('classSchedule.json');
const modSchedule = readJson('modSchedule.json');
const userSchedule = readJson('userShecdule.json');

const bundle = {
  version: 1,
  generatedAt: new Date().toISOString(),
  classSchedule,
  modSchedule,
  userSchedule,
};

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');

const sessionCount = classSchedule.reduce(
  (sum, course) => sum + (course.arrangements?.length || 0),
  0,
);
console.log(
  `bundle 生成：${classSchedule.length} 门课程，${sessionCount} 条课程安排，${userSchedule.events?.length || 0} 条个人日程。`,
);
console.log(`输出：${output}`);
