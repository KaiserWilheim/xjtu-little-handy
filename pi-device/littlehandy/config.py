# -*- coding: utf-8 -*-
"""运行配置：命令行、环境变量、默认值三处合并。"""
from __future__ import annotations

import os
import socket
from dataclasses import dataclass, field

DEFAULT_SERVER = "https://cpd-ctcp.htxg.top/api"
TZ_NAME = "Asia/Shanghai"


@dataclass
class Config:
    server: str = DEFAULT_SERVER
    profile: str = "sim"            # sim | pi
    renderer: str = "auto"          # auto | tk | png | luma
    device_name: str = "桌面提醒器"
    poll_seconds: float = 2.0
    heartbeat_seconds: float = 2.0
    http_timeout: float = 6.0        # 公网冷启动握手实测 4s 左右，3s 容易误判为离线
    hold_ms: int = 600              # 长按判定
    tick_seconds: float = 0.1
    # 设备型号（显示在 App 设备卡片上）
    model: str = field(default_factory=lambda: "raspberrypi-3b")

    @property
    def base_url(self) -> str:
        return self.server.rstrip("/")

    @classmethod
    def from_args(cls, argv: list[str] | None = None) -> "Config":
        import argparse

        parser = argparse.ArgumentParser(prog="littlehandy", description="树莓派桌面提醒器")
        parser.add_argument("--server", default=os.environ.get("LITTLEHANDY_SERVER", DEFAULT_SERVER))
        parser.add_argument("--profile", default=os.environ.get("LITTLEHANDY_PROFILE", "sim"),
                            choices=["sim", "pi"])
        parser.add_argument("--renderer", default=os.environ.get("LITTLEHANDY_RENDERER", "auto"),
                            choices=["auto", "tk", "png", "luma"])
        parser.add_argument("--name", default=os.environ.get("LITTLEHANDY_NAME", "桌面提醒器"))
        parser.add_argument("--poll", type=float, default=float(os.environ.get("LITTLEHANDY_POLL", 2.0)))
        parser.add_argument("--dry-run", action="store_true", help="只打印后端选择，不启动界面")
        parser.add_argument("--check", action="store_true", help="只检查服务器连通性，不启动界面")
        args = parser.parse_args(argv)

        cfg = cls(
            server=args.server,
            profile=args.profile,
            renderer=args.renderer,
            device_name=args.name,
            poll_seconds=args.poll,
            model="raspberrypi-3b" if args.profile == "pi" else f"pc-{socket.gethostname()[:12]}",
        )
        cfg.dry_run = getattr(args, "dry_run", False)
        return cfg
