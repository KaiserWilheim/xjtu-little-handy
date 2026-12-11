# -*- coding: utf-8 -*-
"""主循环：配对 → 轮询 → 提醒 → 按键 → 渲染。"""
from __future__ import annotations

import time
from datetime import datetime

from .client import ClientError, DeviceClient
from .config import Config
from .io.haptic import make_haptic
from .io.keys import KEYS, KeyTracker
from .pairing import PairingController
from .scheduler import ReminderEngine, parse_iso
from .store import Store
from .ui import screens
from .ui.keys_map import KEY_NEXT, KEY_OK, KEY_PREV, KEY_SKIP
from .ui.renderer import make_renderer

MAX_RING_SECONDS = 120


class App:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.store = Store()
        self.client = DeviceClient(cfg.base_url, cfg.http_timeout)
        self.pairing = PairingController(self.store, self.client, cfg.model, cfg.device_name,
                                         interval=cfg.poll_seconds)
        self.reminders = ReminderEngine(self.store)
        self.haptic = make_haptic(cfg.profile, visual=True)
        self.renderer = make_renderer(cfg, self.haptic)
        self.tracker = KeyTracker(cfg.hold_ms)

        self.state: dict = self.store.last_state() or {}
        self.pending_events: list[dict] = []
        self.forced_screen: str | None = None
        self.forced_until = 0.0
        self.cursor = 0
        self.banner = ""
        self.banner_until = 0.0
        self.last_poll = 0.0
        self.online = False
        self.dirty = True
        self.last_error = ""

    # ---------------------------------------------------------------- 小工具
    @property
    def paired(self) -> bool:
        return bool(self.store.device_token)

    def log(self, message: str) -> None:
        print("[%s] %s" % (datetime.now().strftime("%H:%M:%S"), message), flush=True)

    def set_banner(self, text: str, seconds: float = 6.0) -> None:
        self.banner = text
        self.banner_until = time.time() + seconds
        self.dirty = True

    # ---------------------------------------------------------------- 主循环
    def run(self) -> None:
        self.renderer.open()
        self.log("启动 profile=%s server=%s" % (self.cfg.profile, self.cfg.base_url))
        try:
            while not self.renderer.closed():
                now = time.time()
                for kind, key in self.renderer.poll_events():
                    self.feed(kind, key, now)
                if not self.paired:
                    self._guard("配对", self.pairing.tick)
                elif now - self.last_poll >= self.cfg.poll_seconds:
                    self._guard("轮询", self.poll, now)
                for _action, session in self.reminders.tick(now):
                    self.on_ring(session)
                self.relax(now)
                if self.dirty:
                    self.draw(now)
                time.sleep(self.cfg.tick_seconds)
        except KeyboardInterrupt:
            self.log("收到 Ctrl+C，退出")
        finally:
            self.renderer.close()

    def _guard(self, label: str, func, *args) -> None:
        """网络动作的最后一道防线：任何意外异常都只记一笔，绝不让主循环退出。"""
        try:
            func(*args)
        except Exception as error:  # 设备端宁可降级成"离线"，也不许整个进程消失
            self.online = False
            self.last_error = "%s异常：%s" % (label, error)
            self.log(self.last_error)
            self.dirty = True

    def relax(self, now: float) -> None:
        if self.forced_screen and now >= self.forced_until:
            self.forced_screen = None
            self.dirty = True
        if self.banner and now >= self.banner_until:
            self.banner = ""
            self.dirty = True

    # ---------------------------------------------------------------- 按键
    def feed(self, kind: str, key: str, now: float) -> None:
        if kind == "down":
            self.tracker.down(key, now)
            return
        event = self.tracker.up(key, now)
        if event:
            self.handle_key(event, now)

    def handle_key(self, event, now: float) -> None:
        self.log("按键 %s" % event.name)
        if event.key == KEY_PREV:
            if event.long:
                self.refresh_schedule()
            else:
                self.cycle(-1, now)
        elif event.key == KEY_NEXT:
            if event.long:
                self.repair()
            else:
                self.cycle(1, now)
        elif event.key == KEY_OK:
            if event.long:
                self.mute()
            else:
                self.confirm()
        elif event.key == KEY_SKIP:
            self.skip(mute_rest_of_day=event.long)

    def screen_list(self) -> list[str]:
        names = ["next"]
        if not self.state.get("next"):
            names = ["idle"]
        if self.state.get("conflicts"):
            names.append("conflict")
        if (self.state.get("power") or {}).get("isLow"):
            names.append("lowpower")
        if self.state.get("loginRequired"):
            names.append("login")
        names.append("offline")
        return names

    def cycle(self, step: int, now: float) -> None:
        names = self.screen_list()
        self.cursor = (self.cursor + step) % len(names)
        self.forced_screen = names[self.cursor]
        self.forced_until = now + 45
        self.set_banner("画面：" + self.forced_screen)
        self.dirty = True

    def confirm(self) -> None:
        session = self.reminders.ack()
        if session:
            self.pending_events.append({"type": "acked", "sessionId": session.get("id")})
            self.haptic.buzz(0.2)
            self.set_banner("已确认：" + (session.get("name") or ""))
            self.dirty = True
            return
        if not self.online:
            self.last_poll = 0
            self.set_banner("正在重试连接…")
        else:
            self.set_banner("现在没有待确认的提醒")

    def skip(self, mute_rest_of_day: bool = False) -> None:
        session = self.reminders.skip()
        if session:
            self.pending_events.append({"type": "skipped", "sessionId": session.get("id")})
            self.set_banner("已跳过：" + (session.get("name") or ""))
        else:
            self.set_banner("没有可跳过的提醒")
        if mute_rest_of_day:
            self.reminders.mute(8 * 60)
            self.pending_events.append({"type": "muted", "minutes": 480})
            self.set_banner("今天不再提醒")
        self.dirty = True

    def mute(self) -> None:
        until = self.reminders.mute(60)
        self.pending_events.append({"type": "muted", "minutes": 60})
        self.set_banner("静音到 %s" % datetime.fromtimestamp(until).strftime("%H:%M"))
        self.dirty = True

    # ---------------------------------------------------------------- 动作
    def on_ring(self, session: dict) -> None:
        self.log("提醒：%s" % (session.get("name") or session.get("id")))
        self.pending_events.append({"type": "fired", "sessionId": session.get("id")})
        self.dirty = True
        times = 2 if session.get("kind") == "event" else 3
        try:
            self.haptic.pattern(times)
        except Exception as error:
            self.log("震动失败：%s" % error)

    def refresh_schedule(self) -> None:
        if not self.paired:
            self.set_banner("先完成配对")
            return
        self.set_banner("正在重新抓取课表…")
        try:
            payload = self.client.sync(self.store.device_token, "refresh")
            message = payload.get("message") or "已请求重新抓取"
            self.set_banner(message, 8)
        except ClientError as error:
            if error.status == 401:
                self.sign_out("登录已过期")
            else:
                self.set_banner("重新抓取失败：%s" % (error.message or error.code), 8)
        self.last_poll = 0

    def repair(self) -> None:
        self.log("主动重新配对")
        try:
            self.pairing.repair()
            self.set_banner("已重新登记，请看新的配对码", 10)
        except ClientError as error:
            self.set_banner("重新配对失败：%s" % error.message, 8)
        self.state = {}
        self.online = False

    def sign_out(self, reason: str) -> None:
        self.store.clear_identity()
        self.state = {}
        self.online = False
        self.pairing.state = "waiting"
        self.set_banner(reason + "，请重新配对", 10)

    # ---------------------------------------------------------------- 网络
    def poll(self, now: float | None = None) -> None:
        now = now or time.time()
        self.last_poll = now
        if not self.paired:
            return
        try:
            payload = self.client.poll(
                self.store.device_token,
                self.store.seq,
                self.current_screen(now),
                "ringing" if self.reminders.ringing else "idle",
                self.pending_events,
            )
        except ClientError as error:
            self.online = False
            self.last_error = error.message or error.code
            if error.status == 401:
                self.sign_out("设备已被解绑")
            else:
                self.log("轮询失败：%s (%s)" % (self.last_error, error.code))
            self.dirty = True
            return

        self.pending_events = []
        self.online = True
        state = payload.get("state") or {}
        if state:
            self.state = state
            self.store.save_state(state)
            self.reminders.update_sessions(state.get("sessions") or [], state.get("reminderLead"))
            profile = (payload.get("device") or {}).get("profile") or state.get("profile")
            if profile:
                self.store.set("profile", profile)
        next_seq = payload.get("nextSeq")
        if next_seq is not None and int(next_seq) != self.store.seq:
            self.store.set_seq(next_seq)
        for command in payload.get("commands") or []:
            self.execute(command)
        self.dirty = True

    def execute(self, command: dict) -> None:
        action = str(command.get("action") or "")
        params = command.get("params") or {}
        self.log("执行命令 %s" % action)
        ok = True
        try:
            if action == "test_buzz":
                self.haptic.pattern(2)
                self.set_banner("收到指令：震动测试", 4)
            elif action == "test_reminder":
                self.forced_screen = "soon"
                self.forced_until = time.time() + 30
                self.haptic.pattern(2)
                self.set_banner("收到指令：提醒演示", 8)
            elif action == "show_screen":
                target = str(params.get("screen") or "next")
                if target in screens.SCREENS:
                    self.forced_screen = target
                    self.forced_until = time.time() + 30
                    self.set_banner("收到指令：切换到 %s" % target, 6)
                else:
                    ok = False
            elif action == "ack":
                self.reminders.ack()
                self.set_banner("收到指令：确认", 4)
            elif action == "skip":
                self.reminders.skip()
                self.set_banner("收到指令：跳过", 4)
            elif action == "mute":
                minutes = int(params.get("minutes") or 60)
                self.reminders.mute(minutes)
                self.set_banner("收到指令：静音 %d 分钟" % minutes, 6)
            elif action == "refresh_schedule":
                self.refresh_schedule()
            else:
                ok = False
                self.set_banner("未知指令：%s" % action, 6)
        except Exception as error:  # 硬件异常也不许把主循环带崩
            ok = False
            self.log("命令执行失败：%s" % error)
        self.pending_events.append({
            "type": "command",
            "commandId": command.get("id"),
            "action": action,
            "ok": ok,
        })
        self.dirty = True

    # ---------------------------------------------------------------- 画面
    def current_screen(self, now: float) -> str:
        if not self.paired:
            return "pairing"
        if self.forced_screen and now < self.forced_until:
            return self.forced_screen
        if self.reminders.ringing:
            return "soon"
        if not self.online:
            return "offline"
        if self.state.get("loginRequired"):
            return "login"
        if self.state.get("conflicts"):
            return "conflict"
        if (self.state.get("power") or {}).get("isLow"):
            return "lowpower"
        session = self.state.get("next")
        if session:
            minutes = session.get("minutesLeft")
            if isinstance(minutes, (int, float)) and minutes <= 15:
                return "soon"
            return "next"
        return "idle"

    def build_view(self, now: float) -> dict:
        state = dict(self.state)
        if self.paired and not self.online:
            state["offline"] = True
        session = state.get("next")
        if session and session.get("startAt"):
            session = dict(session)
            session["minutesLeft"] = int(round((parse_iso(session["startAt"]) - now) / 60.0))
            state["next"] = session
        screen = self.current_screen(now)
        remain = self.pairing.expires_at - now if self.pairing.expires_at else 0
        return {
            "screen": screen,
            "state": state,
            "banner": self.banner,
            "last_error": self.last_error,
            "hints": screens.default_hints(screen),
            "pairing": {
                "device_no": self.pairing.device_no,
                "pair_code": self.pairing.pair_code,
                "expires_in": max(0, remain),
                "error": self.pairing.error,
            },
        }

    def draw(self, now: float) -> None:
        image = screens.render(self.build_view(now))
        active = getattr(self.haptic, "active", None)
        if callable(active) and active():
            from PIL import ImageDraw

            draw = ImageDraw.Draw(image)
            draw.rectangle([0, 0, image.width - 1, image.height - 1], outline=(240, 96, 96), width=4)
        try:
            self.renderer.show(image)
        except Exception as error:
            self.log("渲染失败：%s" % error)
        self.dirty = False
