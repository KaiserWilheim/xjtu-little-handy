# -*- coding: utf-8 -*-
"""树莓派物理按键：GPIO17/27/22/23 上拉到 3.3V，按下接地。"""
from __future__ import annotations

from collections import deque

from ..ui.keys_map import KEY_NEXT, KEY_OK, KEY_PREV, KEY_SKIP

PINS = {17: KEY_PREV, 27: KEY_OK, 22: KEY_SKIP, 23: KEY_NEXT}


class GpioKeys:
    def __init__(self):
        from gpiozero import Button

        self.queue: deque = deque()
        self.buttons = []
        for pin, key in PINS.items():
            button = Button(pin, pull_up=True, bounce_time=0.05)
            button.when_pressed = (lambda k=key: self.queue.append(("down", k)))
            button.when_released = (lambda k=key: self.queue.append(("up", k)))
            self.buttons.append(button)

    def poll(self):
        events = list(self.queue)
        self.queue.clear()
        return events

    def close(self) -> None:
        for button in self.buttons:
            try:
                button.close()
            except Exception:
                pass
