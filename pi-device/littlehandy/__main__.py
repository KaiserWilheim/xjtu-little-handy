# -*- coding: utf-8 -*-
"""python -m littlehandy --server ... [--profile sim|pi] [--renderer auto|tk|png|luma]"""
from __future__ import annotations

import sys

from .config import Config


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if "--preview" in argv:
        from .preview import render_all

        index = argv.index("--preview")
        out = argv[index + 1] if len(argv) > index + 1 else "preview-out"
        return render_all(out)

    cfg = Config.from_args(argv)
    if "--check" in argv:
        return _check(cfg)
    if getattr(cfg, "dry_run", False):
        print("server  =", cfg.base_url)
        print("profile =", cfg.profile)
        print("renderer=", cfg.renderer)
        return 0

    from .app import App

    App(cfg).run()
    return 0


def _check(cfg) -> int:
    """连通性自检：不开界面，只确认服务器设备接口到底通不通。"""
    import uuid

    from .client import ClientError, DeviceClient

    client = DeviceClient(cfg.base_url, timeout=8.0)
    print("服务器 =", cfg.base_url)

    try:
        health = client._request("/health", method="GET")
        print("健康检查 = 正常", health.get("ok", True))
    except ClientError as error:
        print("健康检查 = 失败：%s（%s）" % (error.message, error.code))
        print("→ 服务器本身没起来，或者地址写错了")
        return 1

    device_id = "check-" + uuid.uuid4().hex[:8]
    try:
        payload = client.register(device_id, cfg.model, "self-check")
    except ClientError as error:
        if error.code == "HTTP_404":
            print("设备接口 = 不存在（HTTP 404）")
            print("→ Node-RED 还没有部署设备接口，需要上传 lib/device.js 与两个 http in 节点")
            return 2
        print("设备接口 = 失败：%s（%s）" % (error.message, error.code))
        return 1

    print("设备接口 = 正常")
    print("设备码 =", payload.get("deviceNo"), "配对码 =", payload.get("pairCode"))
    print("→ 一切就绪，可以直接跑 scripts/run-sim.ps1")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
