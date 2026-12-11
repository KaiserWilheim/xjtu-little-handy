# -*- coding: utf-8 -*-
"""树莓派真机后端：ILI9488 (480x320 SPI) + GPIO 按键 + PWM 背光。"""
from __future__ import annotations

from ...io.gpio_keys import GpioKeys
from ..renderer import BaseRenderer


class LumaRenderer(BaseRenderer):
    def __init__(self, cfg, haptic=None):
        super().__init__()
        self.cfg = cfg
        self.haptic = haptic
        self.keys = None
        self.backlight = None

    def open(self) -> None:
        from luma.core.interface.serial import spi
        from luma.lcd.device import ili9488

        serial = spi(port=0, device=0, gpio_DC=25, gpio_RST=24, bus_speed_hz=32000000)
        self.device = ili9488(serial, width=480, height=320, rotate=1, bgr=True,
                              h_offset=0, v_offset=0)
        self.device.clear()
        try:
            self.keys = GpioKeys()
        except Exception as error:
            print("[luma] 按键 GPIO 不可用：", error, flush=True)
        self._setup_backlight()

    def _setup_backlight(self) -> None:
        try:
            from gpiozero import PWMLED

            self.backlight = PWMLED(18, initial_value=0.6)
        except Exception as error:
            print("[luma] 背光不可用：", error, flush=True)

    def show(self, image) -> None:
        self.device.display(image.convert("RGB"))

    def poll_events(self):
        return self.keys.poll() if self.keys else []

    def close(self) -> None:
        if self.keys:
            self.keys.close()
        if self.backlight:
            try:
                self.backlight.off()
            except Exception:
                pass
        super().close()
