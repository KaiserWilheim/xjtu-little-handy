# -*- coding: utf-8 -*-
"""与服务器设备接口通信（只用标准库 urllib）。"""
from __future__ import annotations

import http.client
import json
import urllib.error
import urllib.request


class ClientError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


class DeviceClient:
    def __init__(self, base_url: str, timeout: float = 3.0):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    # ---------------------------------------------------------------- 底层
    def _request(self, path: str, body: dict | None = None, token: str | None = None,
                 method: str = "POST", timeout: float | None = None) -> dict:
        url = self.base_url + path
        data = None
        headers = {"Accept": "application/json"}
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        if token:
            headers["X-Device-Token"] = token
        request = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=timeout or self.timeout) as response:
                raw = response.read().decode("utf-8")
        except urllib.error.HTTPError as error:
            raw = ""
            try:
                raw = error.read().decode("utf-8")
            except Exception:
                raw = ""
            code, message = "HTTP_%s" % error.code, str(error.reason)
            try:
                payload = json.loads(raw)
                code = payload.get("code") or code
                message = payload.get("message") or message
            except Exception:
                pass
            raise ClientError(error.code, code, message) from None
        except urllib.error.URLError as error:
            raise ClientError(0, "NETWORK", str(getattr(error, "reason", error))) from None
        except TimeoutError:
            raise ClientError(0, "TIMEOUT", "请求超时") from None
        except http.client.HTTPException as error:
            # 对端没回响应就把连接关了（RemoteDisconnected / BadStatusLine）。
            # 这类异常不属于 URLError，以前会一路冒到顶层把整个设备进程带走。
            raise ClientError(0, "CONNECTION_RESET", "连接被服务器中断，稍后重试") from None
        except OSError as error:
            raise ClientError(0, "NETWORK", str(error) or "网络不通") from None

        try:
            return json.loads(raw) if raw else {}
        except ValueError:
            raise ClientError(0, "BAD_RESPONSE", "服务器返回的不是 JSON") from None

    # ---------------------------------------------------------------- 设备接口
    def register(self, device_id: str, model: str, name: str) -> dict:
        return self._request("/device/register", {"deviceId": device_id, "model": model, "name": name})

    def heartbeat(self, device_id: str, claim_secret: str) -> dict:
        return self._request("/device/heartbeat", {"deviceId": device_id, "claimSecret": claim_secret})

    def poll(self, token: str, since_seq: int, screen: str, status: str,
             events: list[dict] | None = None) -> dict:
        return self._request(
            "/device/poll",
            {"sinceSeq": since_seq, "screen": screen, "status": status, "events": events or []},
            token=token,
        )

    def sync(self, token: str, mode: str = "auto") -> dict:
        return self._request("/device/sync", {"mode": mode}, token=token)

    def repair(self, token: str) -> dict:
        return self._request("/device/re-pair", {}, token=token)
