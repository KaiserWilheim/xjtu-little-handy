# -*- coding: utf-8 -*-
"""离线渲染 8 个画面到 PNG（不需要服务器，也不需要树莓派）。"""
from __future__ import annotations

import time
from pathlib import Path

from .ui import screens


def _iso(hour: int, minute: int = 0) -> str:
    now = time.time()
    stamp = time.strftime("%Y-%m-%d", time.localtime(now))
    return "%sT%02d:%02d:00+08:00" % (stamp, hour, minute)


def sample_state(kind: str = "next") -> dict:
    base = {
        "week": 5,
        "weekdayName": "周六",
        "semesterStart": "2026-09-14",
        "summer": False,
        "profile": {"name": "小鲸鱼", "studentNoMasked": "2023****48"},
        "power": {"balance": 23.6, "daysLeft": 12.5, "isLow": False, "roomShort": "东12-305"},
        "reminderLead": {"class": 10, "event": 30},
        "conflicts": [],
        "next": {
            "id": "class:2026-09-19:3:-0-",
            "kind": "class",
            "name": "数据库系统",
            "place": "主楼 A203",
            "teacher": "王老师",
            "startSection": 3,
            "endSection": 4,
            "startAt": _iso(14, 0),
            "endAt": _iso(15, 40),
            "minutesLeft": 42,
        },
        "following": {
            "id": "class:2026-09-19:5:-1-",
            "kind": "class",
            "name": "计算机网络",
            "startAt": _iso(16, 10),
        },
    }
    if kind == "soon":
        base["next"] = dict(base["next"], minutesLeft=8)
    if kind == "idle":
        base["next"] = None
        base["following"] = None
    if kind == "conflict":
        base["conflicts"] = [{
            "courseCode": "COMP3021",
            "name": "数据库系统",
            "type": "moved",
            "target": "主楼 A205",
            "summary": "教室调整为 主楼 A205",
        }]
    if kind == "lowpower":
        base["power"] = dict(base["power"], balance=4.2, daysLeft=1.8, isLow=True)
    if kind == "offline":
        base["offline"] = True
    if kind == "login":
        base["loginRequired"] = True
    return base


def build_view(screen: str) -> dict:
    kind = screen if screen in ("soon", "idle", "conflict", "lowpower", "offline", "login") else "next"
    return {
        "screen": screen,
        "state": sample_state(kind),
        "banner": "断网中 · 下面是上次同步的数据" if screen == "offline" else "",
        "hints": screens.default_hints(screen),
        "pairing": {
            "device_no": "482913",
            "pair_code": "771204",
            "expires_in": 287,
            "error": "",
        },
    }


def render_all(out_dir: str = "preview-out", only: list[str] | None = None) -> int:
    target = Path(out_dir)
    target.mkdir(parents=True, exist_ok=True)
    names = only or list(screens.SCREENS)
    for name in names:
        image = screens.render(build_view(name))
        path = target / ("%s.png" % name)
        image.save(path)
        print("已渲染 %s" % path)
    return 0


if __name__ == "__main__":
    raise SystemExit(render_all())
