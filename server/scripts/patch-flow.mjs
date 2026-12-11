#!/usr/bin/env node
/**
 * 幂等地给 Node-RED 流程注入设备路由。
 *
 * 现有 9 个 http in 节点都汇到同一个 fn-api，所以设备接口只需要再加
 * GET / POST 两个 http in，URL 用 /api/device/:op 交给 api.js 自己分发。
 *
 * 用法：node server/scripts/patch-flow.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const flowFile = path.join(here, '..', 'flows', 'xjtu-schedule.json');

const TAB = 'xjtu-schedule-tab';
const SPECS = [
  { id: 'in-device-post', method: 'post', name: '/api/device/:op (POST)', x: 110, y: 840 },
  { id: 'in-device-get', method: 'get', name: '/api/device/:op (GET)', x: 110, y: 900 },
];

const nodes = JSON.parse(fs.readFileSync(flowFile, 'utf8'));
if (!Array.isArray(nodes)) throw new Error('流程文件不是节点数组');
if (!nodes.some((node) => node.id === 'fn-api')) throw new Error('找不到 fn-api 节点，流程结构变了');

let added = 0;
for (const spec of SPECS) {
  if (nodes.some((node) => node.id === spec.id)) continue;
  nodes.push({
    id: spec.id,
    type: 'http in',
    z: TAB,
    name: spec.name,
    x: spec.x,
    y: spec.y,
    wires: [['fn-api']],
    url: '/api/device/:op',
    method: spec.method,
    upload: false,
    swaggerDoc: '',
  });
  added += 1;
}

if (!added) {
  console.log('设备路由已存在，无需修改');
} else {
  fs.writeFileSync(flowFile, JSON.stringify(nodes, null, 2) + '\n');
  console.log('已注入 ' + added + ' 个 http in 节点：/api/device/:op');
}
console.log('提示：部署到服务器后需要重启 Node-RED 才会生效。');
