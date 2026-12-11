# -*- coding: utf-8 -*-
"""震动后端：电脑用日志/窗口闪动，树莓派用 GPIO（经 MOS 管）。"""
from __future__ import annotations

import time


class Haptic:
    name = "none"

    def buzz(self, seconds: float = 0.5) -> None:
        pass

    def pattern(self, times: int = 3) -> None:
        for _ in range(times):
            self.buzz(0.4)
            time.sleep(0.25)

    def stop(self) -> None:
        pass


class ConsoleHaptic(Haptic):
    name = "console"

    def buzz(self, seconds: float = 0.5) -> None:
        print("[haptic] buzz %.2fs" % seconds, flush=True)


class VisualHaptic(Haptic):
    """电脑演示用：把震动画成屏幕边缘闪动（由 renderer 读这个标志）。"""

    name = "visual"

    def __init__(self):
        self.until = 0.0

    def buzz(self, seconds: float = 0.5) -> None:
        self.until = time.time() + seconds
        print("[haptic] 窗口闪动 %.2fs" % seconds, flush=True)

    def active(self) -> bool:
        return time.time() < self.until

    def stop(self) -> None:
        self.until = 0.0


class GpioHaptic(Haptic):
    """BCM5 经 AO3400 驱动振动马达，绝不直连 GPIO。"""

    name = "gpio"

    def __init__(self, pin: int = 5):
        from gpiozero import OutputDevice  # 只在树莓派上可用

        self.device = OutputDevice(pin, active_high=True, initial_value=False)

    def buzz(self, seconds: float = 0.5) -> None:
        self.device.on()
        time.sleep(seconds)
        self.device.off()

    def stop(self) -> None:
        self.device.off()


def make_haptic(profile: str, visual: bool = False) -> Haptic:
    if profile == "pi":
        try:
            return GpioHaptic()
        except Exception as error:  # 没有硬件时降级，不许崩
            print("[haptic] GPIO 不可用，降级为控制台：", error, flush=True)
            return ConsoleHaptic()
    return VisualHaptic() if visual else ConsoleHaptic()
