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

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | /api/health | 健康检查 |
| POST | /api/auth/login | 校验学校登录 Cookie，签发 token 并抓取课表 |
| GET | /api/auth/session | 当前学生信息 |
| POST | /api/auth/logout | 注销 token |
| GET | /api/schedule | 返回课表 bundle |
| GET | /api/schedule?refresh=1 | 强制刷新官方课表 |
| PUT/POST | /api/sync | 上传课表修改和个人日程 |
| GET | /api/electricity | 电费、用量和预计耗尽日期 |
| GET | /api/power/status | 电费 UI 数据，包含最多 8 条 history |
| GET | /api/app/latest | 最新 APK 版本、下载地址、size、sha256、更新说明 |

除 /api/health 和 /api/auth/login 外，请求需要：

~~~http
Authorization: Bearer <token>
~~~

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

## 部署

1. 把 server/ 部署到目标机器（例如 /srv/xjtu-schedule-server）。
2. 在 server 目录执行 npm install。
3. 用 systemd 启动 Node-RED，例如：

~~~ini
[Service]
Type=simple
User=root
Environment=TZ=Asia/Shanghai
ExecStart=/usr/local/bin/node-red --userDir /path/to/xjtu-schedule-server
Restart=on-failure
~~~

4. 参考 server/Caddyfile.example 配置反向代理；/app/* 指向 APK 静态目录。
5. 用 /api/health 和 /api/app/latest 做回归检查。

## 安全

- 学校 Cookie 使用 AES-256-GCM 加密，token 只保存 SHA-256 哈希。
- 不要提交真实 Cookie、密码、server/data、server/users、tokens.json 或 secret.key。
- relay token 只放在环境变量和 systemd 配置中，不写入代码或仓库。
- 当前服务端没有面向公网的多租户隔离设计，部署时请限制访问范围并定期轮换 token。
