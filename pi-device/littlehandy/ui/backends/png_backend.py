# -*- coding: utf-8 -*-
"""无界面后端：把每帧存成 PNG，供自动化测试与截图。"""
from __future__ import annotations

import os
from pathlib import Path

from ..renderer import BaseRenderer


class PngRenderer(BaseRenderer):
    def __init__(self, cfg, out_dir: str | Path | None = None):
        super().__init__()
        base = out_dir or os.environ.get("LITTLEHANDY_FRAMES") or Path.cwd() / "frames"
        self.out_dir = Path(base)
        self.count = 0

    def open(self) -> None:
        self.out_dir.mkdir(parents=True, exist_ok=True)

    def show(self, image) -> None:
        self.count += 1
        image.save(self.out_dir / ("frame-%04d.png" % self.count))
        image.save(self.out_dir / "latest.png")
