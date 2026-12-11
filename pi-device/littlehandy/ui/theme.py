# -*- coding: utf-8 -*-
"""配色与字体。480x320 深色主题，白天/夜晚都能看清。"""
from __future__ import annotations

import os

from PIL import Image, ImageDraw, ImageFont

W, H = 480, 320

BG = (11, 15, 20)
PANEL = (19, 25, 35)
LINE = (34, 44, 58)
FG = (236, 241, 247)
DIM = (140, 154, 172)
FAINT = (70, 80, 92)
ACCENT = (86, 180, 255)
WARN = (250, 170, 60)
ERR = (240, 96, 96)
OK = (80, 200, 140)

FONT_REGULAR = [
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/simhei.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]
FONT_BOLD = [
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/simhei.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
]

_cache: dict = {}


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    key = (size, bold)
    if key in _cache:
        return _cache[key]
    for path in (FONT_BOLD if bold else FONT_REGULAR) + FONT_REGULAR:
        if os.path.exists(path):
            loaded = ImageFont.truetype(path, size)
            _cache[key] = loaded
            return loaded
    loaded = ImageFont.load_default()
    _cache[key] = loaded
    return loaded


def new_canvas() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    image = Image.new("RGB", (W, H), BG)
    return image, ImageDraw.Draw(image)
