import os
import sys
import time

sys.path.insert(0, ".")
os.environ.setdefault("LITTLEHANDY_HOME", os.path.abspath(".runtime-smoke"))

from littlehandy.config import Config
from littlehandy.preview import build_view
from littlehandy.ui import screens
from littlehandy.ui.backends.tk_backend import TkRenderer

cfg = Config(server="http://127.0.0.1:9/api", profile="sim", renderer="tk")
renderer = TkRenderer(cfg)
renderer.open()
renderer.show(screens.render(build_view("next")))
renderer.root.after(120, lambda: renderer._push("down", "ok"))
renderer.root.after(140, lambda: renderer._push("up", "ok"))

deadline = time.time() + 1.2
events = []
while time.time() < deadline:
    events.extend(renderer.poll_events())
    renderer.root.update()
    time.sleep(0.02)
renderer.close()
print("tk ok events=", events)
