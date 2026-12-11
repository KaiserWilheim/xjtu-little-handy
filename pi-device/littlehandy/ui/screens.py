# -*- coding: utf-8 -*-
"""8 个画面：配对 / 下一节 / 即将开始 / 今天没课 / 调课 / 离线 / 需登录 / 低电费。"""
from __future__ import annotations

from PIL import Image, ImageDraw

from .theme import (ACCENT, DIM, ERR, FAINT, FG, H, LINE, OK, PANEL, W, WARN, font,
                    new_canvas)

SCREENS = ("pairing", "next", "soon", "idle", "conflict", "offline", "login", "lowpower")


def _text(draw: ImageDraw.ImageDraw, xy, text: str, size: int, fill, bold: bool = False,
          anchor: str = "la") -> None:
    draw.text(xy, text, font=font(size, bold), fill=fill, anchor=anchor)


def _wrap(draw: ImageDraw.ImageDraw, xy, text: str, size: int, fill, max_width: int,
          line_height: int, bold: bool = False) -> int:
    lines, current = [], ""
    for char in str(text):
        if draw.textlength(current + char, font=font(size, bold)) > max_width and current:
            lines.append(current)
            current = char
        else:
            current += char
    if current:
        lines.append(current)
    x, y = xy
    for line in lines:
        _text(draw, (x, y), line, size, fill, bold)
        y += line_height
    return y


def _key_hints(draw: ImageDraw.ImageDraw, hints) -> None:
    for index, (label, active) in enumerate(hints):
        x = 18 + index * 116
        color = FG if active else FAINT
        draw.rounded_rectangle([x, 264, x + 100, 294], radius=7, outline=color, width=2)
        _text(draw, (x + 50, 279), label, 14, color, anchor="mm")


def _header(draw: ImageDraw.ImageDraw, left: str, status: str, color) -> None:
    draw.rectangle([0, 0, W, 31], fill=PANEL)
    _text(draw, (16, 6), left, 15, DIM)
    width = draw.textlength(status, font=font(15))
    dot_x = W - 18 - width - 14
    draw.ellipse([dot_x, 12, dot_x + 10, 22], fill=color)
    _text(draw, (W - 18, 6), status, 15, color, anchor="ra")
    draw.line([0, 31, W, 31], fill=LINE)


def _divider(draw: ImageDraw.ImageDraw) -> None:
    draw.line([306, 44, 306, 262], fill=LINE)


def _countdown(draw: ImageDraw.ImageDraw, value: str, unit: str, color, size: int = 96) -> None:
    _text(draw, (393, 128), value, size, color, bold=True, anchor="mm")
    _text(draw, (393, 128 + size // 2 + 22), unit, 16, DIM, anchor="ma")


def _course_block(draw: ImageDraw.ImageDraw, kicker: str, name: str, meta1: str, meta2: str,
                  color, top: int = 44) -> None:
    _text(draw, (16, top), kicker, 15, color)
    y = _wrap(draw, (16, top + 22), name, 32, FG, 274, 38, bold=True)
    _text(draw, (16, y + 4), meta1, 16, FG)
    _text(draw, (16, y + 26), meta2, 15, DIM)
    draw.line([16, y + 52, 292, y + 52], fill=LINE)


def _state_helpers(state: dict):
    week = state.get("week")
    weekday = state.get("weekdayName") or ""
    left = ("第 %s 周 · %s" % (week, weekday)) if week else "等待同步"
    if state.get("loginRequired"):
        status, color = "需要登录", ERR
    elif state.get("offline"):
        status, color = "离线", ERR
    elif state.get("stale"):
        status, color = "数据可能过期", WARN
    else:
        status, color = "在线", OK
    return left, status, color


def _power_line(state: dict) -> str:
    power = state.get("power") or {}
    balance = power.get("balance")
    if balance is None:
        return "电费 未知"
    days = power.get("daysLeft")
    tail = (" · 剩 %.0f 天" % days) if isinstance(days, (int, float)) else ""
    return "电费 %.1f 元%s" % (balance, tail)


def _bottom_text(state: dict) -> str:
    profile = state.get("profile") or {}
    who = profile.get("name") or ""
    if who:
        who = "%s · %s" % (who, profile.get("studentNoMasked") or "")
    return "　".join(part for part in (_power_line(state), who) if part)


def pairing(view: dict) -> Image.Image:
    image, draw = new_canvas()
    info = view.get("pairing") or {}
    _header(draw, "等待配对", "配对模式", WARN)
    _text(draw, (W // 2, 56), "在手机 App 里添加这台设备", 17, FG, anchor="ma")
    _text(draw, (W // 2, 84), "我的 → 桌面设备 → 添加设备", 14, DIM, anchor="ma")

    draw.rounded_rectangle([24, 108, 232, 196], radius=12, fill=PANEL, outline=LINE, width=1)
    draw.rounded_rectangle([248, 108, 456, 196], radius=12, fill=PANEL, outline=ACCENT, width=2)
    _text(draw, (128, 122), "设备码", 14, DIM, anchor="ma")
    _text(draw, (128, 148), info.get("device_no") or "------", 40, FG, bold=True, anchor="ma")
    _text(draw, (352, 122), "配对码", 14, DIM, anchor="ma")
    _text(draw, (352, 148), info.get("pair_code") or "------", 40, ACCENT, bold=True, anchor="ma")

    remain = info.get("expires_in")
    if isinstance(remain, (int, float)) and remain > 0:
        minutes, seconds = divmod(int(remain), 60)
        _text(draw, (W // 2, 212), "配对码 %d:%02d 后自动刷新" % (minutes, seconds), 14, DIM, anchor="ma")
    else:
        _text(draw, (W // 2, 212), "正在向服务器登记…", 14, DIM, anchor="ma")

    if info.get("error"):
        reason = str(info.get("error") or "稍后自动重试").strip()
        if len(reason) > 24:
            reason = reason[:23] + "…"
        _text(draw, (W // 2, 238), reason, 12, WARN, anchor="ma")
    _text(draw, (W // 2, 286), "长按【下一屏】可重新生成配对码", 12, FAINT, anchor="ma")
    return image


def next_screen(view: dict) -> Image.Image:
    state = view["state"]
    left, status, color = _state_helpers(state)
    image, draw = new_canvas()
    _header(draw, left, status, color)
    _divider(draw)
    session = state.get("next")
    if session:
        _course_block(draw, "下一节 · %s" % _clock(session.get("startAt")), session.get("name") or "",
                      _meta_line(session), session.get("teacher") or "", DIM)
        following = state.get("following")
        extra = ("之后　%s　%s" % (following.get("name") or "", _clock(following.get("startAt")))
                 if following else "之后　暂无安排")
        _text(draw, (16, 214), extra, 15, DIM)
        minutes = session.get("minutesLeft")
        if isinstance(minutes, (int, float)):
            _countdown(draw, "%02d" % max(0, int(minutes)), "分钟后开始", ACCENT)
        else:
            _countdown(draw, "--", "分钟后开始", DIM)
    else:
        _text(draw, (16, 60), "今天没有课了", 32, FG, bold=True)
        _text(draw, (16, 108), "好好休息一会儿", 16, DIM)
        _countdown(draw, "--", "下一节", DIM)
    _key_hints(draw, view.get("hints") or default_hints("next"))
    _bottom_bar(draw, view)
    return image


def soon(view: dict) -> Image.Image:
    state = view["state"]
    left, _, _ = _state_helpers(state)
    image, draw = new_canvas()
    _header(draw, left, "震动提醒中", WARN)
    _divider(draw)
    session = state.get("next") or {}
    minutes = session.get("minutesLeft")
    _course_block(draw, "还有 %s 分钟 · %s" % (minutes, _clock(session.get("startAt"))),
                  session.get("name") or "", _meta_line(session), session.get("teacher") or "", WARN)
    _countdown(draw, "%02d" % int(minutes or 0), "分钟后开始", WARN)
    _key_hints(draw, view.get("hints") or default_hints("soon"))
    _bottom_bar(draw, view)
    return image


def idle(view: dict) -> Image.Image:
    state = view["state"]
    left, status, color = _state_helpers(state)
    image, draw = new_canvas()
    _header(draw, left, status, color)
    _divider(draw)
    _text(draw, (16, 60), "今天没课了", 32, FG, bold=True)
    _text(draw, (16, 108), "看看本周还有没有安排", 16, DIM)
    _countdown(draw, "—", "今天没课", DIM, size=64)
    _key_hints(draw, view.get("hints") or default_hints("idle"))
    _bottom_bar(draw, view)
    return image


def conflict(view: dict) -> Image.Image:
    state = view["state"]
    left, _, _ = _state_helpers(state)
    image, draw = new_canvas()
    _header(draw, left, "课程调整", WARN)
    draw.rectangle([0, 32, 4, 268], fill=WARN)
    changes = state.get("conflicts") or []
    first = changes[0] if changes else {}
    _text(draw, (16, 46), "课程调整 · 与官网不一致", 15, WARN)
    _text(draw, (16, 68), first.get("name") or "课表有变更", 32, FG, bold=True)
    _text(draw, (16, 112), first.get("summary") or "请打开手机 App 查看详情", 18, FG)
    if len(changes) > 1:
        _text(draw, (16, 142), "另有 %d 处调整" % (len(changes) - 1), 15, DIM)
    _text(draw, (16, 186), "提醒仍按 App 里的课表执行", 14, DIM)
    _countdown(draw, str(len(changes)), "处调整", WARN, size=52)
    _key_hints(draw, view.get("hints") or default_hints("conflict"))
    _bottom_bar(draw, view)
    return image


def offline(view: dict) -> Image.Image:
    view = dict(view)
    view.pop("banner", None)  # 顶部红条已经显示，底栏不重复
    state = dict(view["state"])
    left, _, _ = _state_helpers(state)
    image, draw = new_canvas()
    _header(draw, left, "离线", ERR)
    draw.rectangle([0, 32, W, 60], fill=(48, 22, 22))
    reason = str(view.get("last_error") or "断网中 · 下面是上次同步的数据").strip()
    if len(reason) > 30:
        reason = reason[:29] + "…"
    _text(draw, (16, 36), reason, 14, ERR)
    session = state.get("next")
    _divider(draw)
    if session:
        _course_block(draw, "下一节 · %s（缓存）" % _clock(session.get("startAt")),
                      session.get("name") or "", _meta_line(session), "数据来自本地缓存",
                      DIM, top=74)
        minutes = session.get("minutesLeft")
        _countdown(draw, "%02d" % int(minutes or 0), "分钟后开始（估算）", DIM)
    else:
        _text(draw, (16, 84), "离线中", 32, FG, bold=True)
        _text(draw, (16, 132), "恢复网络后自动同步", 16, DIM)
    _key_hints(draw, view.get("hints") or default_hints("offline"))
    _bottom_bar(draw, view)
    return image


def login(view: dict) -> Image.Image:
    state = view["state"]
    left, _, _ = _state_helpers(state)
    image, draw = new_canvas()
    _header(draw, left, "需要登录", ERR)
    _divider(draw)
    _text(draw, (16, 64), "需要重新登录", 32, FG, bold=True)
    _text(draw, (16, 112), "在手机 App「我的」里重新登录", 17, DIM)
    _text(draw, (16, 140), "登录后本机会自动恢复提醒", 17, DIM)
    _text(draw, (16, 190), "短按【确认】重试", 14, FAINT)
    _key_hints(draw, view.get("hints") or default_hints("login"))
    _bottom_bar(draw, view)
    return image


def lowpower(view: dict) -> Image.Image:
    image = next_screen(view)
    draw = ImageDraw.Draw(image)
    draw.rectangle([0, 32, W, 40], fill=WARN)
    _text(draw, (16, 44), _power_line(view["state"]) + " · 电费偏低", 15, WARN)
    return image


def _bottom_bar(draw: ImageDraw.ImageDraw, view: dict) -> None:
    draw.rectangle([0, 298, W, H], fill=PANEL)
    draw.line([0, 298, W, 298], fill=LINE)
    banner = view.get("banner")
    if banner:
        _text(draw, (14, 306), banner, 11, WARN)
    _text(draw, (W - 14, 306), _bottom_text(view["state"]), 11, DIM, anchor="ra")


def _clock(value) -> str:
    text = str(value or "")
    return text[11:16] if len(text) >= 16 else "--:--"


def _meta_line(session: dict) -> str:
    place = session.get("place") or ""
    if session.get("kind") == "event":
        return "个人日程" + ((" · " + place) if place else "")
    start = session.get("startSection")
    end = session.get("endSection")
    section = ("第 %s–%s 节" % (start, end)) if start and end else ""
    return " · ".join(part for part in (place, section) if part)


def default_hints(screen: str):
    if screen == "soon":
        return [("上一屏", False), ("确认", True), ("跳过", True), ("下一屏", False)]
    return [("上一屏", True), ("确认", False), ("跳过", False), ("下一屏", True)]


RENDERERS = {
    "pairing": pairing,
    "next": next_screen,
    "soon": soon,
    "idle": idle,
    "conflict": conflict,
    "offline": offline,
    "login": login,
    "lowpower": lowpower,
}


def render(view: dict) -> Image.Image:
    screen = view.get("screen") or "next"
    return RENDERERS.get(screen, next_screen)(view)
