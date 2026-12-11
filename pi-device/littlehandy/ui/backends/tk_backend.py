# -*- coding: utf-8 -*-
"""电脑演示用 Tk 窗口：键盘 A/S/D/F、方向键，或点底部按键框。"""
from __future__ import annotations

import os
import tempfile
import tkinter as tk

from ..keys_map import KEY_NEXT, KEY_OK, KEY_PREV, KEY_SKIP
from ..renderer import BaseRenderer
from ...ui.theme import H, W


class TkRenderer(BaseRenderer):
    def __init__(self, cfg):
        super().__init__()
        self.cfg = cfg
        self.events: list[tuple[str, str]] = []
        self._photo = None
        self._temp = os.path.join(tempfile.gettempdir(), "littlehandy-frame.png")

    def open(self) -> None:
        self.root = tk.Tk()
        self.root.title("LittleHandy · 桌面提醒器（电脑演示）")
        self.root.resizable(False, False)
        self.canvas = tk.Canvas(self.root, width=W, height=H, highlightthickness=0, bg="#0b0f14")
        self.canvas.pack()
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

        mapping = {
            "a": KEY_PREV, "s": KEY_OK, "d": KEY_SKIP, "f": KEY_NEXT,
            "Left": KEY_PREV, "Down": KEY_OK, "Up": KEY_SKIP, "Right": KEY_NEXT,
            "A": KEY_PREV, "S": KEY_OK, "D": KEY_SKIP, "F": KEY_NEXT,
        }
        for name, key in mapping.items():
            self.root.bind("<KeyPress-%s>" % name, lambda _e, k=key: self._push("down", k))
            self.root.bind("<KeyRelease-%s>" % name, lambda _e, k=key: self._push("up", k))
        self.canvas.bind("<ButtonPress-1>", self._on_click)
        self.canvas.bind("<ButtonRelease-1>", lambda _e: self._push("up", self._clicked))
        self.root.update()

    def _on_close(self) -> None:
        self._closed = True
        try:
            self.root.destroy()
        except Exception:
            pass

    def _push(self, kind: str, key: str) -> None:
        self.events.append((kind, key))

    def _on_click(self, event) -> None:
        index = min(3, max(0, (event.x - 18) // 116))
        self._clicked = (KEY_PREV, KEY_OK, KEY_SKIP, KEY_NEXT)[index]
        self._push("down", self._clicked)

    def poll_events(self):
        if self._closed:
            return []
        try:
            self.root.update()
        except Exception:
            self._closed = True
            return []
        events, self.events = self.events, []
        return events

    def show(self, image) -> None:
        if self._closed:
            return
        try:
            from PIL import ImageTk

            self._photo = ImageTk.PhotoImage(image)
        except Exception:
            image.save(self._temp)
            self._photo = tk.PhotoImage(file=self._temp)
        self.canvas.delete("all")
        self.canvas.create_image(0, 0, anchor="nw", image=self._photo)
        try:
            self.root.update()
        except Exception:
            self._closed = True
