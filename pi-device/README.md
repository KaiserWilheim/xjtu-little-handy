# LittleHandy · 树莓派桌面提醒器

桌面上的那块小屏：显示下一节课、还剩几分钟，课前 10 分钟震动提醒，
按键就能"确认 / 跳过"，还能看电费余额和课程调整。
和手机 App、服务器三端联动：**在 App 里点测试，这台设备立刻震一下**。

> 没有树莓派也能跑：电脑上 `.\scripts\run-sim.ps1` 直接开一个 480×320 窗口，
> 逻辑、画面、按键、网络全部和真机一致，只是"震动"变成屏幕红框闪动。

---

## 1. 三分钟跑起来（只需要 Python + Pillow）

```powershell
cd xjtu-little-handy/pi-device
python -m pip install pillow        # 一般已经有了
.\scripts\run-sim.ps1
```

窗口打开后是「等待配对」画面，显示 **设备码** 和 **配对码**：

1. 手机 App → 我的 → 桌面设备 → 添加设备
2. 选中服务器上等待配对的设备（设备码对得上）
3. 输入设备屏幕上的 6 位配对码 → 配对成功
4. 设备自动切到「下一节课」，App 里点「测试震动」，窗口红框闪三下（真机是马达震）

按键：

| 操作 | 短按 | 长按 0.6s |
| --- | --- | --- |
| 上一屏 (A / ←) | 切换画面 | 重新抓取课表 |
| 确认 (S / ↓) | 确认提醒 | 静音 1 小时 |
| 跳过 (D / ↑) | 跳过这次提醒 | 今天不再提醒 |
| 下一屏 (F / →) | 切换画面 | 重新配对 |

鼠标点画面底部的四个框等于短按。

## 2. 八个画面

| 画面 | 什么时候出现 |
| --- | --- |
| `pairing` | 还没配对：左右并排显示设备码 / 配对码，5 分钟自动换码 |
| `next` | 常态：下一节课 + 倒计时 |
| `soon` | 距上课 ≤15 分钟或正在震动提醒（橙色） |
| `idle` | 今天没课了 |
| `conflict` | 课表和官网不一致（调课 / 停课 / 换教室） |
| `offline` | 断网：用本地缓存继续倒计时，顶部红条提示 |
| `login` | 服务器说需要重新登录 |
| `lowpower` | 电费偏低（服务器判定 isLow） |

截图：`python -m littlehandy --preview preview-out`，输出 480×320 的 8 张 PNG。

## 3. 目录结构

```text
pi-device/
├─ littlehandy/
│  ├─ config.py       命令行 / 环境变量 → 运行配置
│  ├─ store.py        本地 JSON：设备身份、令牌、已确认/已跳过、状态缓存
│  ├─ client.py       设备接口 HTTP 客户端（只用标准库）
│  ├─ pairing.py      配对状态机：注册 → 等 App 输码 → 已绑定
│  ├─ scheduler.py    提醒调度：提前 N 分钟、确认、跳过、静音
│  ├─ app.py          主循环：轮询 → 按键 → 提醒 → 渲染
│  ├─ preview.py      离线渲染 8 个画面
│  ├─ ui/             配色、8 个画面、渲染后端（tk / png / luma）
│  └─ io/             按键、震动（控制台 / 红框 / GPIO）
├─ tests/             32 个用例：单元 + 假服务器端到端（零依赖）
├─ scripts/           run-sim / selftest / e2e-device / deploy-pi
└─ deploy/            systemd 服务
```

## 4. 和服务器怎么说话

设备令牌放在 `X-Device-Token` 头里，和学生 Bearer 完全分开。

| 接口 | 用途 |
| --- | --- |
| `POST /api/device/register` | 首次登记，拿 deviceNo / claimSecret / pairCode |
| `POST /api/device/heartbeat` | 未配对时刷新配对码；配对后拿 deviceToken + 用户信息 |
| `POST /api/device/poll` | 每 2 秒一次：上报画面和事件，拉状态和待执行命令 |
| `POST /api/device/sync` | 设备主动"重新抓取"（复用服务器 refreshStudentSchedule） |
| `POST /api/device/re-pair` | 设备主动重新配对：吊销旧令牌，回到配对画面 |

`poll` 请求体：`{sinceSeq, screen, status, events[]}`；
响应：`{ok, serverTime, nextSeq, state, commands[], device}`。
命令：`test_buzz / test_reminder / show_screen / ack / skip / mute / refresh_schedule`。
执行完在下一轮 `poll` 里回执 `{type:"command", commandId, action, ok}`。

## 5. 树莓派真机

硬件（详见 `../docs/PI_PLAN.md`）：

| 件 | 说明 |
| --- | --- |
| 3.5" ILI9488 480×320 SPI 屏 | 接 SPI0，DC=GPIO25，RST=GPIO24，背光=GPIO18 |
| 4 个轻触按键 | GPIO17/27/22/23，另一脚接 GND，内部上拉 |
| 振动马达 + MOS 管 | 马达信号接 GPIO5，**必须经 MOS 管**，不许直连 |
| 树莓派 3B | 自带 WiFi，无 RTC，时间靠 NTP |

部署（在开发机执行，会把代码同步过去并装开机自启）：

```bash
./scripts/deploy-pi.sh pi@raspberrypi https://cpd-ctcp.htxg.top/api
ssh pi@raspberrypi journalctl -u littlehandy -f
```

手动跑一次：

```bash
cd /opt/littlehandy
python3 -m littlehandy --profile pi --renderer luma
```

依赖：`pip3 install -r requirements-pi.txt`（luma.lcd + gpiozero + Pillow）。
没有屏幕/马达时会自动降级到 PNG 输出和控制台日志，**不会崩**，方便先通链路再上硬件。

## 6. 测试

```powershell
python tests/run_all.py     # 32 个用例，含假服务器真 HTTP 端到端
.\scripts\selftest.ps1      # 上面 + 8 张画面截图
.\scripts\e2e-device.ps1    # 再把服务器端设备接口测试也跑一遍
```

`tests/mock_server.py` 是一个 120 行的假服务器，覆盖 register / heartbeat /
poll / sync / re-pair，所以**没有 Node 服务也能验证整条链路**。

`scripts/smoke-tk.py` 单独验证电脑窗口能开、能贴图、能收按键，排查渲染问题很好用。

## 7. 常见问题

- **画面全白/花屏**：SPI 没开（`sudo raspi-config` → Interface → SPI），或 DC/RST 接错。
- **震动不转**：马达电流大，必须 MOS 管 + 独立供电；用 `--profile sim` 先确认逻辑触发。
- **时间不对**：3B 没有 RTC，开机等 NTP；服务器下发的 `semesterStart` 决定周次。
- **被解绑了**：App 里解绑或令牌过期后，设备自动回到配对画面重新登记（长按下一屏也能手动重配对）。
