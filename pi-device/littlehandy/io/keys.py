# -*- coding: utf-8 -*-
"""按键事件与长按判定（与具体硬件解耦）。"""
from __future__ import annotations

import time
from dataclasses import dataclass

KEY_PREV = "prev"
KEY_OK = "ok"
KEY_SKIP = "skip"
KEY_NEXT = "next"

KEYS = (KEY_PREV, KEY_OK, KEY_SKIP, KEY_NEXT)


@dataclass
class KeyEvent:
    key: str
    long: bool = False

    @property
    def name(self) -> str:
        return self.key + ("-long" if self.long else "")


class KeyTracker:
    """把 按下/松开 折成 短按/长按 事件。"""

    def __init__(self, hold_ms: int = 600):
        self.hold_s = hold_ms / 1000.0
        self._down_at: dict[str, float] = {}

    def down(self, key: str, now: float | None = None) -> None:
        self._down_at[key] = now or time.time()

    def up(self, key: str, now: float | None = None) -> KeyEvent | None:
        started = self._down_at.pop(key, None)
        if started is None:
            return None
        elapsed = (now or time.time()) - started
        return KeyEvent(key, long=elapsed >= self.hold_s)


# 电脑端键位映射：A/S/D/F + 方向键
TK_KEY_MAP = {
    "a": KEY_PREV, "s": KEY_OK, "d": KEY_SKIP, "f": KEY_NEXT,
    "Left": KEY_PREV, "Down": KEY_OK, "Up": KEY_SKIP, "Right": KEY_NEXT,
}
