# XJTU Little Handy Server

移动端的 Node-RED 后端：负责教务登录态、课表抓取/解析、电费查询、token 与加密 Cookie，以及把本地修改同步回 App。

## 运行前提

- Node.js 20 或更高版本
- Node-RED 4.x
- Caddy 或同类反向代理（生产环境建议 HTTPS）
- 电费功能需要一台能访问 ssn.xjtu.edu.cn 的 Windows 电脑运行本地 relay

## 本地启动

~~~bash
cd server
npm install
npm install -g node-red
node-red --userDir .
~~~

默认监听 127.0.0.1:1880。server/settings.js 只负责 HTTP 入口和 CORS，业务逻辑在 server/lib/api.js。

数据目录默认是 server 目录本身（即 lib 的上一级）；也可以通过 XJTU_SERVER_ROOT 指定：

~~~bash
XJTU_SERVER_ROOT=/path/to/server node-red --userDir .
~~~
## 目录

```text
server/
├── lib/api.js                  # 登录/课表/电费/token/加密/同步
├── lib/auto-refresh.js         # 每日 02:00-06:00 的串行刷新队列
├── flows/xjtu-schedule.json    # 8 个 HTTP 入口 → api.handle
├── settings.js                 # 127.0.0.1:1880、CORS、functionGlobalContext
├── scripts/
│   ├── parse-class-schedule.mjs
│   ├── build-bundle.mjs
│   └── test-auto-refresh.mjs
├── input/index.html             # 保存的课表页面（离线调试用）
├── data/                        # 运行时数据，不提交
├── Caddyfile.block
└── README.md
```

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| POST | `/api/auth/login` | `{cookies}` → 校验 `currentUser.do`，签发 token，抓取课表 |
| GET | `/api/auth/session` | 当前学生 |
| POST | `/api/auth/logout` | 注销 token |
| GET | `/api/schedule` | 返回 bundle |
| PUT/POST | `/api/sync` | 上传三份 JSON |
| GET | `/api/schedule?refresh=1` | 强制重新抓官方课表并返回 bundle |
| GET | `/api/electricity` | 电费/用量/预计耗尽日期（房间取学校官网当前选中地址） |
| GET | `/api/power/status` | 电费 UI 数据（房间取学校官网当前选中地址） |
| GET | `/api/app/latest` | 最新 APK 版本号、下载地址、`size`、`sha256`、更新说明；由 `APP_LATEST_VERSION` / `APP_UPDATE_URL` / `APP_LATEST_SIZE` / `APP_LATEST_SHA256` 控制 |

除 `/api/health`、`/api/auth/login` 外，需要：

```http
Authorization: Bearer <token>
```

## 设备接口（桌面提醒器）

树莓派端在 `../pi-device/`。服务器这边由 `lib/device.js` 提供全部设备接口，
`lib/events.js` 负责把课表 bundle + 个人日程展开成"今天的事件流"。

| 接口 | 鉴权 | 说明 |
| --- | --- | --- |
| `POST /api/device/register` | 无 | 首次登记，返回 deviceNo / claimSecret / 6 位配对码（5 分钟有效） |
| `POST /api/device/heartbeat` | claimSecret | 未配对时轮换配对码；配对后返回 deviceToken 和用户信息 |
| `POST /api/device/poll` | X-Device-Token | 每 2 秒：上报画面/事件，返回 state + commands + nextSeq |
| `POST /api/device/sync` | X-Device-Token | 设备主动同步 / 重新抓取（复用 refreshStudentSchedule，10 分钟冷却） |
| `POST /api/device/re-pair` | X-Device-Token | 设备主动重新配对，旧令牌立即失效 |
| `POST /api/device/pending` | Bearer | App 拉"等待配对"的设备列表（不含配对码） |
| `POST /api/device/pair` | Bearer | App 用 deviceNo + 配对码绑定，失败最多 5 次 |
| `POST /api/device/list` | Bearer | App 拉自己名下的设备 |
| `POST /api/device/command` | Bearer | App 下发测试/控制命令（120 秒内有效，最多 20 条） |
| `POST /api/device/unpair` | Bearer | App 解绑，设备下次轮询会收到 401 并回到配对画面 |

路由由 `scripts/patch-flow.mjs` 注入到 Node-RED（`/api/device/:op` 的 GET/POST 两个 http-in，
和现有 9 个 http-in 一样 wire 到 `fn-api`）。改完记得重启 Node-RED。

## 数据与脚本

- server/lib/api.js：登录、抓取、解析、加密、同步、latest。
- server/flows/xjtu-schedule.json：HTTP 入口到 api.handle 的 dispatcher。
- server/scripts/parse-class-schedule.mjs：离线解析保存的教务页面。
- server/scripts/build-bundle.mjs：把 classSchedule、modSchedule、userSchedule 合并成 bundle。
- server/data/：运行时数据，不提交；仓库只保留 .gitkeep。
- server/input/：离线调试输入，不提交；仓库只保留 .gitkeep。

## 电费 relay

服务器访问 SSN 可能被拒绝，因此由用户电脑运行 tools/ssn-relay.mjs，再通过 Cloudflare Named Tunnel 暴露给服务器。启动前设置：

~~~powershell
$env:CLOUDFLARE_TUNNEL_ID = '<tunnel-id>'
$env:CLOUDFLARE_TUNNEL_NAME = '<tunnel-name>'
$env:SSN_RELAY_HOSTNAME = '<relay-hostname>'
$env:SSN_RELAY_TOKEN = '<relay-token>'
.\tools\start-relay.cmd
~~~

然后在服务端 systemd drop-in 里设置：

~~~ini
[Service]
Environment=SSN_RELAY_URL=https://<relay-hostname>
Environment=SSN_RELAY_TOKEN=<relay-token>
~~~

## 电费/课表同步逻辑

- 电费阈值固定 **10 天**；`/api/power/status` 同时返回余额（元）、房间名、短房间号（`roomShort`，如 `B06-010401-1`）、预计耗尽日期，以及最多 8 条 `history`（只含 `at`、`balance`）供 App 趋势图使用。
- 电费预测：每个学号最多保留 8 条读数；首次只有 1 条时按 0.5 元/天，之后对读数做线性拟合；新读数先尝试丢弃 30 分钟内的旧记录，否则丢最早一条；检测到余额突然增加 1 元以上视为充值，删除阶跃前记录。App 用 `depletionDate` 和本地日期计算剩余天数（当天=0）。
- `GET /api/schedule?refresh=1` 强制重抓官方课表；`/api/schedule` 默认只读缓存。手动刷新有 60 秒冷却；冷却时只做普通同步并在 `bundle.refresh` 返回 `cooldown/retryAfterMs`。服务器另有每天 02:00–06:00 的自动刷新队列，见下一节。
- 官方课表解析前先算 SHA-256：同一份 `sourceHash` 不重复解析；失败/未变化时沿用旧课表。
- 每条 `modSchedule` 修改带 `baseHash`。同步时如果官方内容变了且与 base 不同，返回 `conflicts`；App 弹窗让用户选「使用官方 / 保留我的」。

## 每日自动刷新

服务器每天 **02:00–06:00（Asia/Shanghai）** 扫描 `users/` 下的学号目录，按学号排序后串行刷新官方课表。没有人数硬上限；当前规模约 100 人。

- 基础间隔 5 秒：每分钟最多约 12 个用户，正常 100 人约 8–12 分钟。
- 只启动一个 worker，不会同时请求多个账号。
- 遇到 429/403/5xx 或超时，间隔翻倍，最大 60 秒；连续 3 个失败暂停 5 分钟，连续 10 个失败停止当天队列。
- 401/登录态失效只跳过该用户；网络错误最多重试 1 次（间隔 60 秒）。
- 06:00 后不再启动新用户，剩余记录为 `deferred`，次日继续。
- 进程在窗口中途重启时，`officialMeta.lastAutoRefreshAt` 为当天的用户会跳过。
- 手动刷新与自动刷新共用 per-student 锁；手动冷却仍是 60 秒，自动刷新不会覆盖 `manualRefreshAt`。
- 运行汇总写入 `data/auto-refresh-state.json`（运行时文件，不提交），日志关键字为 `[auto-refresh]`，学号已脱敏。

可用环境变量（都有默认值）：

```ini
AUTO_REFRESH_ENABLED=true
AUTO_REFRESH_WINDOW_START=02:00
AUTO_REFRESH_WINDOW_END=06:00
AUTO_REFRESH_GAP_MS=5000
AUTO_REFRESH_MAX_GAP_MS=60000
AUTO_REFRESH_MAX_ATTEMPTS=2
AUTO_REFRESH_DRY_RUN=0
```

## 部署

```bash
# 上传 server/ 到 /opt/xjtu-schedule-server
cd /opt/xjtu-schedule-server
npm install
node scripts/parse-class-schedule.mjs input/index.html data/classSchedule.json
node scripts/build-bundle.mjs data

# Node-RED systemd
systemctl enable --now xjtu-schedule-server
systemctl status xjtu-schedule-server --no-pager

# Caddy
cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak
cat Caddyfile.block >> /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
```

systemd 关键内容：

```ini
[Service]
Type=simple
User=root
Environment=TZ=Asia/Shanghai
ExecStart=/usr/local/bin/node-red --userDir /opt/xjtu-schedule-server
Restart=on-failure
```

验证：

```bash
curl -s https://cpd-ctcp.htxg.top/api/health
curl -s -H "Authorization: Bearer <token>" https://cpd-ctcp.htxg.top/api/schedule
curl -s -H "Authorization: Bearer <token>" "https://cpd-ctcp.htxg.top/api/electricity"
```

## 安全

- 学校 Cookie 使用 AES-256-GCM 加密，token 只保存 SHA-256 哈希。
- 不要提交真实 Cookie、密码、server/data、server/users、tokens.json 或 secret.key。
- relay token 只放在环境变量和 systemd 配置中，不写入代码或仓库。
- 当前服务端没有面向公网的多租户隔离设计，部署时请限制访问范围并定期轮换 token。
