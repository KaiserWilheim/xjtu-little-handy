# xjtu-schedule-helper / server

CTCP 侧内容：Node-RED 服务器、教务课表/电费抓取、token 与加密 Cookie、课表解析和部署文件。

移动端在上一级目录；本地只保留已经解析好的 `data/*.json`，服务器按学号保存官方课表、课表修改、个人日程三份数据。

## 运行前提

- Node.js ≥ 20，Node-RED 4.1.0
- Caddy 负责 HTTPS 和 `/api/*` 反代
- 电费需要用户 PC 上运行 `tools/ssn-relay.mjs`，服务器通过 `SSN_RELAY_URL` 访问
- 域名 `cpd-ctcp.htxg.top` 的 A 记录指向 `47.95.212.189`（Cloudflare 灰云仅 DNS）

## 目录

```text
server/
├── lib/api.js                  # 登录/课表/电费/token/加密/同步
├── flows/xjtu-schedule.json    # 8 个 HTTP 入口 → api.handle
├── settings.js                 # 127.0.0.1:1880、CORS、functionGlobalContext
├── scripts/
│   ├── parse-class-schedule.mjs
│   └── build-bundle.mjs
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

## 教务抓取

课表不再解析保存的 HTML 作为主路径，而是：

```text
POST https://jwxt.xjtu.edu.cn/jwapp/sys/wdkb/modules/xskcb/xskcb.do
XNXQDM=2026-2027-1
```

从 `datas.xskcb.rows[].YPSJDD` 解析 `6周 星期三 1-4节 5-6043`，按课程编号分组、按 `day/start/end/place` 合并周次。当前 10 门课、25 条安排。

`parse-class-schedule.mjs` 保留为离线调试入口；服务器默认输入 `input/index.html`，输出 `data/classSchedule.json`。

```bash
node scripts/parse-class-schedule.mjs input/index.html data/classSchedule.json
node scripts/build-bundle.mjs data
```

## 电费 relay

阿里云 IP 访问 `ssn.xjtu.edu.cn` 会 403，所以本机运行：

```bash
RELAY_TOKEN=<token> node ../tools/ssn-relay.mjs
```

**正式使用固定 Named Tunnel，不要用 quick tunnel。** 已创建 `xjtu-ssn-relay`；在用户 PC 上直接双击：

```text
tools/start-relay.cmd
```

脚本会启动 `tools/ssn-relay.mjs` 和 `cloudflared tunnel run xjtu-ssn-relay`，并在缺省时生成 `%USERPROFILE%\.cloudflared\config.yml`。`ssn-relay.htxg.top` 需要橙色云朵（Named Tunnel 必须经过 Cloudflare）；主站 `cpd-ctcp.htxg.top` 维持灰色仅 DNS。

把地址写进 systemd：

```ini
# /etc/systemd/system/xjtu-schedule-server.service.d/relay.conf
[Service]
Environment=SSN_RELAY_URL=https://ssn-relay.htxg.top
Environment=SSN_RELAY_TOKEN=<token>
```

`systemctl daemon-reload && systemctl restart xjtu-schedule-server`。SSN `addr/list` 目前为空、`bind` 返回 500001，因此房间优先取 App「登录电费官网」WebView 里**当前选中**的缴费地址（直接读 `#addr_list .list.active .address` 的 id/text），服务器再用 `/region` 区域树解析 roomId；只有 session 里没有房间时才回退到 `addr/list` 或最近一次电费记录。若仍找不到，返回 409 `SSN_ROOM_NOT_FOUND`。`readSession()` 必须同时返回 `roomId` 和 `roomName`，否则 `/api/power/status` 会恒返回 409。

## 电费/课表同步逻辑

- 电费阈值固定 **10 天**；`/api/power/status` 同时返回余额（元）、房间名、短房间号（`roomShort`，如 `B06-010401-1`）、预计耗尽日期。
- 电费预测：每个学号最多保留 8 条读数；首次只有 1 条时按 0.5 元/天，之后对读数做线性拟合；新读数先尝试丢弃 30 分钟内的旧记录，否则丢最早一条；检测到余额突然增加 1 元以上视为充值，删除阶跃前记录。App 用 `depletionDate` 和本地日期计算剩余天数（当天=0）。
- `GET /api/schedule?refresh=1` 强制重抓官方课表；`/api/schedule` 默认只读缓存，不自动刷新。手动刷新有 60 秒冷却；冷却时只做普通同步并在 `bundle.refresh` 返回 `cooldown/retryAfterMs`。
- 官方课表解析前先算 SHA-256：同一份 `sourceHash` 不重复解析；失败/未变化时沿用旧课表。
- 每条 `modSchedule` 修改带 `baseHash`。同步时如果官方内容变了且与 base 不同，返回 `conflicts`；App 弹窗让用户选「使用官方 / 保留我的」。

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

- 学校 Cookie 使用 AES-256-GCM 加密保存，token 只保存 SHA-256 哈希。
- 不要提交真实 Cookie、密码、`/opt/xjtu-schedule-server/data/` 或保存的登录页面。
- 树莓派/设备端不在本目录，全部延后。
