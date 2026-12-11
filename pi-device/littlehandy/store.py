# -*- coding: utf-8 -*-
"""设备本地存储：设备身份、令牌、代办状态、最后一版状态缓存。"""
from __future__ import annotations

import json
import os
from pathlib import Path


def home_dir() -> Path:
    base = os.environ.get("LITTLEHANDY_HOME")
    path = Path(base) if base else Path.home() / ".littlehandy"
    path.mkdir(parents=True, exist_ok=True)
    return path


class Store:
    """一个 JSON 文件放全部小状态，读写都加锁（单进程足够）。"""

    def __init__(self, path: Path | None = None):
        self.path = Path(path) if path else home_dir() / "device.json"
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.data: dict = {}
        self.load()

    # ---------------------------------------------------------------- 基础
    def load(self) -> dict:
        try:
            self.data = json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            self.data = {}
        return self.data

    def save(self) -> None:
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.path)

    def get(self, key: str, default=None):
        return self.data.get(key, default)

    def set(self, key: str, value) -> None:
        self.data[key] = value
        self.save()

    def drop(self, *keys: str) -> None:
        for key in keys:
            self.data.pop(key, None)
        self.save()

    def clear_identity(self) -> None:
        self.drop("device_token", "profile")

    # ---------------------------------------------------------------- 便捷属性
    @property
    def device_id(self) -> str:
        return self.data.get("device_id") or ""

    @property
    def claim_secret(self) -> str:
        return self.data.get("claim_secret") or ""

    @property
    def device_token(self) -> str:
        return self.data.get("device_token") or ""

    @property
    def profile(self) -> dict:
        return self.data.get("profile") or {}

    @property
    def seq(self) -> int:
        return int(self.data.get("seq") or 0)

    def set_seq(self, value: int) -> None:
        self.data["seq"] = int(value or 0)
        self.save()

    # ---------------------------------------------------------------- 提醒状态
    def acked_ids(self) -> set[str]:
        return set(self.data.get("acked") or [])

    def skipped_ids(self) -> set[str]:
        return set(self.data.get("skipped") or [])

    def mark_acked(self, session_id: str) -> None:
        ids = self.acked_ids()
        ids.add(session_id)
        self.set("acked", sorted(ids)[-200:])

    def mark_skipped(self, session_id: str) -> None:
        ids = self.skipped_ids()
        ids.add(session_id)
        self.set("skipped", sorted(ids)[-200:])

    def mute_until(self) -> float:
        return float(self.data.get("mute_until") or 0)

    def set_mute_until(self, value: float) -> None:
        self.set("mute_until", float(value))

    # ---------------------------------------------------------------- 状态缓存
    def save_state(self, state: dict) -> None:
        self.data["last_state"] = state
        self.data["last_state_at"] = __import__("time").time()
        self.save()

    def last_state(self) -> dict | None:
        return self.data.get("last_state")

    def last_state_age(self) -> float:
        at = float(self.data.get("last_state_at") or 0)
        return (__import__("time").time() - at) if at else float("inf")
