# -*- coding: utf-8 -*-
"""渲染后端工厂。一个后端要：open / show / poll_events / closed / close。"""
from __future__ import annotations

import time


class BaseRenderer:
    def __init__(self):
        self._closed = False

    def open(self) -> None:
        pass

    def close(self) -> None:
        self._closed = True

    def show(self, image) -> None:
        raise NotImplementedError

    def poll_events(self):
        return []

    def closed(self) -> bool:
        return self._closed

    def tick(self) -> None:
        """每帧调用，给图形后端泵事件的机会。"""
        pass


def make_renderer(cfg, haptic=None):
    choice = cfg.renderer
    if choice == "auto":
        choice = "luma" if cfg.profile == "pi" else "tk"
    if choice == "tk":
        try:
            from .backends.tk_backend import TkRenderer

            return TkRenderer(cfg)
        except Exception as error:  # 没有图形环境就改成存 PNG，绝不崩
            print("[renderer] Tk 不可用（%s），改为 PNG 输出" % error, flush=True)
            choice = "png"
    if choice == "luma":
        from .backends.luma_backend import LumaRenderer

        return LumaRenderer(cfg, haptic)
    from .backends.png_backend import PngRenderer

    return PngRenderer(cfg)
