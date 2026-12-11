# -*- coding: utf-8 -*-
"""配对状态机：未绑定 → 注册 → 等 App 输码 → 已绑定。"""
from __future__ import annotations

import time
import uuid

from .client import ClientError, DeviceClient
from .store import Store

STATE_NEW = "new"
STATE_WAITING = "waiting"
STATE_PAIRED = "paired"
STATE_ERROR = "error"


class PairingController:
    def __init__(self, store: Store, client: DeviceClient, model: str, name: str,
                 interval: float = 2.0):
        self.store = store
        self.client = client
        self.model = model
        self.name = name
        self.interval = interval
        self.state = STATE_PAIRED if store.device_token else STATE_WAITING
        self.error = ""
        self._next_attempt = 0.0

    # ---------------------------------------------------------------- 展示用
    @property
    def device_no(self) -> str:
        return str(self.store.get("device_no") or "")

    @property
    def pair_code(self) -> str:
        return str(self.store.get("pair_code") or "")

    @property
    def expires_at(self) -> float:
        return float(self.store.get("pair_code_expires_at") or 0)

    # ---------------------------------------------------------------- 主循环调用
    def tick(self) -> str:
        if self.store.device_token:
            self.state = STATE_PAIRED
            return self.state
        now = time.time()
        if now < self._next_attempt:
            return self.state
        try:
            self._ensure_registered()
            payload = self.client.heartbeat(self.store.device_id, self.store.claim_secret)
            if payload.get("status") == "paired" and payload.get("deviceToken"):
                self.store.set("device_token", payload["deviceToken"])
                self.store.set("profile", payload.get("profile") or {})
                self.store.drop("pair_code", "pair_code_expires_at")
                self.state = STATE_PAIRED
                self.error = ""
            else:
                self.state = STATE_WAITING
                if payload.get("pairCode"):
                    self.store.set("pair_code", payload["pairCode"])
                if payload.get("deviceNo"):
                    self.store.set("device_no", payload["deviceNo"])
                expires = payload.get("pairCodeExpiresAt")
                if expires:
                    self.store.set("pair_code_expires_at", _parse_iso(expires))
                self.error = ""
            self._next_attempt = now + self.interval
        except ClientError as error:
            self.state = STATE_ERROR
            self.error = _describe(error)
            print("[pairing] 登记失败：%s" % self.error, flush=True)
            self._next_attempt = now + min(30.0, 4.0 + 2.0 * min(4, int(error.status > 0)))
        return self.state

    def _ensure_registered(self) -> None:
        if self.store.device_id and self.store.claim_secret:
            return
        device_id = self.store.device_id or str(uuid.uuid4())
        payload = self.client.register(device_id, self.model, self.name)
        self.store.set("device_id", device_id)
        self.store.set("claim_secret", payload.get("claimSecret") or "")
        self.store.set("device_no", payload.get("deviceNo") or "")
        self.store.set("pair_code", payload.get("pairCode") or "")
        expires = payload.get("pairCodeExpiresAt")
        self.store.set("pair_code_expires_at", _parse_iso(expires) if expires else 0)

    def repair(self) -> None:
        """设备主动重新配对：服务器吊销旧令牌，本地清身份。"""
        token = self.store.device_token
        if token:
            try:
                payload = self.client.repair(token)
                if payload.get("deviceNo"):
                    self.store.set("device_no", payload["deviceNo"])
                if payload.get("pairCode"):
                    self.store.set("pair_code", payload["pairCode"])
                if payload.get("pairCodeExpiresAt"):
                    self.store.set("pair_code_expires_at", _parse_iso(payload["pairCodeExpiresAt"]))
            except ClientError as error:
                self.error = error.message
        self.store.clear_identity()
        self.state = STATE_WAITING
        self._next_attempt = 0.0


def _describe(error: ClientError) -> str:
    """把底层错误翻译成一眼能看懂的一句话，方便现场排查。"""
    if error.code == "HTTP_404":
        return "服务器没部署设备接口 (404)"
    if error.code == "NETWORK":
        return "连不上服务器，检查网络"
    if error.code == "TIMEOUT":
        return "响应超时，稍后重试"
    return error.message or error.code or "未知错误"


def _parse_iso(value: str) -> float:
    from datetime import datetime

    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except Exception:
        return time.time() + 300
