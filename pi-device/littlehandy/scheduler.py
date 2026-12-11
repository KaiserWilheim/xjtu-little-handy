# -*- coding: utf-8 -*-
"""提醒调度：提前 N 分钟震动，支持确认 / 跳过 / 静音。"""
from __future__ import annotations

import time
from datetime import datetime

from .store import Store


def parse_iso(value) -> float:
    if not value:
        return 0.0
    text = str(value).replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text).timestamp()
    except Exception:
        return 0.0


class ReminderEngine:
    """纯时间计算，不碰硬件；app.py 把 ring 结果翻译成震动/画面。"""

    def __init__(self, store: Store, lead_class: int = 10, lead_event: int = 30):
        self.store = store
        self.lead_class = lead_class
        self.lead_event = lead_event
        self.sessions: list[dict] = []
        self.ringing: dict | None = None
        self.ring_started = 0.0
        self.ring_repeats = 0

    # ---------------------------------------------------------------- 数据同步
    def update_sessions(self, sessions: list[dict], lead: dict | None = None) -> None:
        self.sessions = [item for item in sessions if item.get("startAt")]
        if lead:
            self.lead_class = int(lead.get("class") or self.lead_class)
            self.lead_event = int(lead.get("event") or self.lead_event)
        if self.ringing:
            current = self._find(self.ringing.get("id"))
            if current is None:
                self.ringing = None

    def _find(self, session_id: str) -> dict | None:
        for item in self.sessions:
            if item.get("id") == session_id:
                return item
        return None

    def lead_minutes(self, session: dict) -> int:
        return self.lead_event if session.get("kind") == "event" else self.lead_class

    def remind_at(self, session: dict) -> float:
        return parse_iso(session.get("startAt")) - self.lead_minutes(session) * 60

    # ---------------------------------------------------------------- 主循环
    def tick(self, now: float | None = None) -> list[tuple[str, dict]]:
        now = now or time.time()
        actions: list[tuple[str, dict]] = []
        acked = self.store.acked_ids()
        skipped = self.store.skipped_ids()

        if now < self.store.mute_until():
            return actions

        if self.ringing:
            session = self._find(self.ringing.get("id"))
            if session is None or session.get("id") in acked or session.get("id") in skipped:
                self.ringing = None
            elif now - self.ring_started > 120:
                # 两分钟没回应就当静默确认
                self.store.mark_acked(session["id"])
                self.ringing = None
            else:
                if now - self.ring_started >= 20 and self.ring_repeats < 3:
                    self.ring_repeats += 1
                    self.ring_started = now
                    actions.append(("ring", session))
            return actions

        for session in self.sessions:
            session_id = session.get("id") or ""
            if not session_id or session_id in acked or session_id in skipped:
                continue
            at = self.remind_at(session)
            start = parse_iso(session.get("startAt"))
            if not at or not start:
                continue
            if at <= now <= start:
                self.ringing = session
                self.ring_started = now
                self.ring_repeats = 0
                actions.append(("ring", session))
                break
        return actions

    # ---------------------------------------------------------------- 用户动作
    def ack(self) -> dict | None:
        session = self.ringing
        if not session:
            return None
        self.store.mark_acked(session["id"])
        self.ringing = None
        return session

    def skip(self) -> dict | None:
        session = self.ringing
        if not session:
            # 没有正在提醒的，就跳过"下一次会响的"
            pending = [item for item in self.sessions
                       if item.get("id") not in self.store.skipped_ids()
                       and item.get("id") not in self.store.acked_ids()
                       and parse_iso(item.get("startAt")) > time.time()]
            session = pending[0] if pending else None
        if not session:
            return None
        self.store.mark_skipped(session["id"])
        self.ringing = None
        return session

    def mute(self, minutes: int = 60) -> float:
        until = time.time() + minutes * 60
        self.store.set_mute_until(until)
        self.ringing = None
        return until
