#!/usr/bin/env python3
"""Local bridge between the Glowbeat browser extension and your lights.

The extension samples colours from the video you're watching and POSTs them here.
This server forwards them to the lights at a rate they can handle, and restores
each light to how it was when the video pauses or stops.

  python ambient_bridge.py                      # all lights
  python ambient_bridge.py --light bedroom      # one light (partial name ok)
  python ambient_bridge.py --dry-run            # no lights: print colours in the terminal

Listens on 127.0.0.1 only.
"""
from __future__ import annotations

import argparse
import colorsys
import json
import signal
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

AUTH_HEADER = "X-Glowbeat"  # the extension sends this; plain web pages can't without a CORS preflight
RESTORE_DPS = {"1", "2", "3", "4", "5", "20", "21", "22", "23", "24"}  # switch/mode/bright/temp/colour


def log(msg: str) -> None:
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def warmth_pct(r: int, g: int, b: int) -> int:
    """Map a colour to a white temperature for white-only (CCT) lights: 0 = warm, 100 = cool."""
    return max(0, min(100, round(50 + (b - r) / 255 * 60)))


# ---- live control (DP 28 "control_data") ------------------------------------
# Newer Tuya lights have a live-control command that takes either a colour or white
# (brightness + temperature) and can fade ("gradient") instead of jumping. It doesn't
# change the light's saved mode or colour, so restoring afterwards is clean.
CONTROL_DP = "28"
WHITE_IN, WHITE_OUT = 0.15, 0.25   # saturation to switch to the white LEDs / back to colour


def control_value(fade: bool, h: int = 0, s: int = 0, v: int = 0, bright: int = 0, temp: int = 0) -> str:
    """control_data string: change mode (0 direct, 1 gradient) + h, s, v, bright, temp as 4 hex digits.
    h 0-360; s, v, bright, temp 0-1000 (temp 0 = warm, 1000 = cool)."""
    return f"{1 if fade else 0}{h:04x}{s:04x}{v:04x}{bright:04x}{temp:04x}"


def plan_control(r: int, g: int, b: int, v: float, beat: bool, in_white: bool,
                 real_white: bool = False) -> tuple[str, bool]:
    """What to send for one colour: (control_data string, now_in_white).
    By default pale colours are mixed from the colour LEDs (softer, keeps the picture's tint).
    With real_white they use the white LEDs instead, warm or cool to match, with hysteresis
    so a scene hovering at the edge doesn't flip back and forth. Beats jump; the rest fades."""
    h, s, _ = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    in_white = real_white and s < (WHITE_OUT if in_white else WHITE_IN)
    level = max(0, min(1000, round(v * 1000)))   # 0 = LEDs dark, for black scenes
    if in_white:
        return control_value(not beat, bright=level, temp=warmth_pct(r, g, b) * 10), True
    return control_value(not beat, round(h * 360) % 360, round(s * 1000), level), False


def control_for_saved(saved: dict, fade: bool = True) -> str | None:
    """control_data that shows a saved state again (white or colour), or None if unknown."""
    mode = saved.get("21")
    if mode == "white" and "22" in saved:
        return control_value(fade, bright=int(saved["22"]), temp=int(saved.get("23", 500)))
    c = saved.get("24") or ""
    if mode == "colour" and len(c) == 12:
        return control_value(fade, int(c[0:4], 16), int(c[4:8], 16), int(c[8:12], 16))
    return None


def _complete(dps: dict) -> bool:
    """True if a light's state includes power and mode (newer DPS 20/21 or older 1/2)."""
    return ("20" in dps and "21" in dps) or ("1" in dps and "2" in dps)


def _restore_values(saved: dict) -> dict:
    """The values to send back. Writing a colour switches these lights into colour mode,
    so when the light was in white mode only power, mode, brightness and temperature go back."""
    mode = saved.get("21", saved.get("2"))
    if mode == "white":
        return {k: v for k, v in saved.items() if k not in ("24", "5")}
    if mode == "colour":
        return {k: v for k, v in saved.items() if k not in ("22", "23", "3", "4")}
    return dict(saved)


class Light:
    def __init__(self, info: dict, mode: str, real_white: bool = False):
        self.info = info
        self.real_white = real_white  # pale scenes on the white LEDs (brighter) or mixed from colour
        self.name = info["name"]
        self.mode = mode            # auto | control | rgb | cct
        self.in_white = False       # control mode: currently on the white LEDs
        self.bulb = None
        self.saved: dict | None = None
        self.last_full: dict | None = None   # last complete state read, in case a read comes back partial
        self.retry_at = 0.0

    def _connect(self):
        import light_core as lc
        if self.bulb is None:
            self.bulb = lc._bulb(self.info)
        return self.bulb

    def _drop(self, err) -> None:
        import light_core as lc
        log(f"{self.name}: {err} (retrying in 3s)")
        lc._cache.pop(self.info["id"], None)
        self.bulb = None
        self.retry_at = time.time() + 3

    @staticmethod
    def _drain(bulb, limit: int = 10) -> None:
        """Read and discard replies left over from colours sent without waiting."""
        bulb.set_socketTimeout(0.15)
        try:
            for _ in range(limit):
                if not bulb.receive():
                    break
        finally:
            bulb.set_socketTimeout(5)

    def save_state(self) -> None:
        if self.saved is not None:
            return
        # Colours are sent without waiting for replies, so the socket can hold leftover
        # replies that carry only the changed values (e.g. just the colour). Keep asking
        # until the light reports its whole state (power and mode included).
        bulb = self._connect()
        self._drain(bulb)
        full: dict = {}
        for _ in range(4):
            st = bulb.status()
            dps = st.get("dps", {}) if isinstance(st, dict) else {}
            full = {k: v for k, v in dps.items() if k in RESTORE_DPS}
            if _complete(full):
                break
            time.sleep(0.2)
        if _complete(full):
            self.saved = self.last_full = full
            log(f"{self.name}: saved state {self.saved}")
        elif self.last_full:
            self.saved = self.last_full
            log(f"{self.name}: light gave a partial state; will restore the last full one {self.saved}")
        else:
            self.saved = {}
            log(f"{self.name}: couldn't read the light's state; it will stay as the video leaves it")

    def apply(self, r: int, g: int, b: int, v: float, beat: bool = False) -> None:
        if time.time() < self.retry_at:
            return
        try:
            self.save_state()
            bulb = self._connect()
            v = max(0.0, min(1.0, v))
            if self.mode == "auto" and self.info.get("codes", {}).get(CONTROL_DP) == "control_data":
                # The light doesn't answer live-control commands, so there is no reply to wait for.
                self.mode = "control"
                log(f"{self.name}: live control (fades, {'real' if self.real_white else 'mixed'} white)")
            if self.mode == "control":
                value, white = plan_control(r, g, b, v, beat, self.in_white, self.real_white)
                if white != self.in_white:
                    log(f"{self.name}: {'white LEDs' if white else 'colour LEDs'}")
                self.in_white = white
                bulb.set_value(CONTROL_DP, value, nowait=True)
                return
            v = max(0.02, v)                # plain colour/white commands bottom out at ~1%
            if self.mode in ("auto", "rgb"):
                h, s, _ = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
                if self.mode == "auto":
                    res = bulb.set_hsv(h, s, v)  # first call waits for a reply to detect support
                    if isinstance(res, dict) and res.get("Error"):
                        log(f"{self.name}: no colour support ({res.get('Error')}), using white mode")
                        self.mode = "cct"
                    else:
                        self.mode = "rgb"
                        log(f"{self.name}: colour mode")
                        return
                else:
                    bulb.set_hsv(h, s, v, nowait=True)
                    return
            bulb.set_white_percentage(
                brightness=max(1, round(v * 100)), colourtemp=warmth_pct(r, g, b), nowait=True
            )
        except Exception as e:  # network hiccup, light offline, etc.
            self._drop(e)

    def restore(self) -> None:
        if self.saved is None:
            return
        try:
            if self.saved:
                bulb = self._connect()
                self._drain(bulb)
                back = control_for_saved(self.saved) if self.mode == "control" else None
                if back and self.saved.get("20", True):
                    # Live control never changed the light's saved settings: just fade back.
                    bulb.set_value(CONTROL_DP, back, nowait=True)
                else:
                    bulb.set_multiple_values(_restore_values(self.saved))
            log(f"{self.name}: restored")
        except Exception as e:
            self._drop(e)
        self.saved = None
        self.in_white = False


class DryRunLight:
    name = "dry-run"
    mode = "rgb"

    def apply(self, r, g, b, v, beat=False):
        rr, gg, bb = (round(c * v) for c in (r, g, b))
        print(f"\x1b[48;2;{rr};{gg};{bb}m      \x1b[0m rgb({r},{g},{b}) brightness {v:.2f}"
              + ("  BEAT" if beat else ""), flush=True)

    def restore(self):
        log("dry-run: restore")


class Engine:
    """Latest-value-wins: only the newest colour is sent, at most max_hz times a second.

    A stop (or silence) doesn't restore the lights at once: it waits `stop_grace` seconds,
    and a colour arriving in that time cancels it. Buffering, a seek or an ad break then
    just holds the last colour instead of flashing the lights back to white.
    """

    def __init__(self, lights, max_hz: float, idle_timeout: float, stop_grace: float = 3.0):
        self.lights = lights
        self.period = 1.0 / max_hz
        self.idle_timeout = idle_timeout
        self.stop_grace = stop_grace
        self.lock = threading.Lock()
        self.pending = None
        self.stop_at: float | None = None   # restore at this time unless a colour arrives first
        self.active = False
        self.last_msg = 0.0
        self.sent = 0
        self.closing = False
        self.beat_times: list[float] = []
        self.last_item = None               # for /health: the last colour sent to the lights   # for /health: beats received in the last 10 s
        threading.Thread(target=self._loop, daemon=True).start()

    def submit(self, r, g, b, v, beat: bool = False) -> None:
        with self.lock:
            # a beat stays marked even if a newer colour replaces it before it is sent
            if beat:
                now = time.time()
                self.beat_times = [t for t in self.beat_times if now - t < 10] + [now]
            beat = beat or bool(self.pending and self.pending[4])
            self.pending = (r, g, b, v, beat)
            self.stop_at = None
            self.last_msg = time.time()

    def stop(self) -> None:
        with self.lock:
            self.pending = None
            if self.stop_at is None:
                self.stop_at = time.time() + self.stop_grace

    def _loop(self) -> None:
        while not self.closing:
            t0 = time.time()
            with self.lock:
                item, self.pending = self.pending, None
                if self.active and self.stop_at is None and t0 - self.last_msg > self.idle_timeout:
                    self.stop_at = t0          # silence already lasted long enough
                stop = self.stop_at is not None and t0 >= self.stop_at
                if stop:
                    self.stop_at = None
            if item is not None:
                if not self.active:
                    log("video playing: syncing lights")
                self.active = True
                for light in self.lights:
                    light.apply(*item)
                self.sent += 1
                self.last_item = item
            elif stop and self.active:
                log("video stopped: restoring lights")
                for light in self.lights:
                    light.restore()
                self.active = False
            time.sleep(max(0.0, self.period - (time.time() - t0)))


def make_handler(engine: Engine):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):  # keep the terminal quiet
            pass

        def _reply(self, code: int, body: dict) -> None:
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _authorised(self) -> bool:
            if self.headers.get(AUTH_HEADER) != "1":
                self._reply(403, {"error": "forbidden"})
                return False
            return True

        def do_GET(self):
            if not self._authorised():
                return
            if self.path == "/health":
                self._reply(200, {
                    "ok": True,
                    "active": engine.active,
                    "beats_last_10s": sum(1 for t in engine.beat_times if time.time() - t < 10),
                    "sent": engine.sent,
                    "last": engine.last_item and dict(zip("rgbv", engine.last_item[:4])),
                    "lights": [{"name": l.name, "mode": l.mode} for l in engine.lights],
                })
            else:
                self._reply(404, {"error": "not found"})

        def do_POST(self):
            if not self._authorised():
                return
            try:
                n = int(self.headers.get("Content-Length", 0))
                body = json.loads(self.rfile.read(n) or b"{}")
            except (ValueError, json.JSONDecodeError):
                self._reply(400, {"error": "bad json"})
                return
            if self.path == "/color":
                try:
                    r, g, b = (max(0, min(255, int(body[k]))) for k in ("r", "g", "b"))
                    v = max(0.0, min(1.0, float(body["v"])))
                    beat = bool(body.get("beat", False))
                except (KeyError, ValueError, TypeError):
                    self._reply(400, {"error": "need r, g, b (0-255) and v (0-1)"})
                    return
                engine.submit(r, g, b, v, beat)
                self._reply(200, {"ok": True})
            elif self.path == "/stop":
                engine.stop()
                self._reply(200, {"ok": True})
            else:
                self._reply(404, {"error": "not found"})

    return Handler


def main() -> None:
    p = argparse.ArgumentParser(description="Bridge the Glowbeat extension to your lights")
    p.add_argument("--light", "-l", default="all", help="light name (partial ok) or 'all'")
    p.add_argument("--port", type=int, default=8766)
    p.add_argument("--max-hz", type=float, default=10.0,
                   help="max updates per second sent to the lights (Tuya lights cope with ~5-10)")
    p.add_argument("--mode", choices=["auto", "rgb", "cct"], default="auto",
                   help="auto detects colour support; cct = white-only battens")
    p.add_argument("--stop-grace", type=float, default=3.0,
                   help="after the video stops, wait this many seconds before restoring the lights")
    p.add_argument("--idle-timeout", type=float, default=4.0,
                   help="restore lights if no colour arrives for this many seconds")
    p.add_argument("--white", choices=["mixed", "real"], default="mixed",
                   help="pale scenes: mixed from the colour LEDs (softer) or the white LEDs (brighter)")
    p.add_argument("--dry-run", action="store_true", help="don't touch lights; print colours")
    a = p.parse_args()

    if a.dry_run:
        lights = [DryRunLight()]
    else:
        import light_core as lc
        lights = [Light(info, a.mode, a.white == "real") for info in lc.resolve(a.light)]
    engine = Engine(lights, a.max_hz, a.idle_timeout, a.stop_grace)
    server = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(engine))
    log(f"bridge on http://127.0.0.1:{a.port} for: {', '.join(l.name for l in lights)}")
    def _shutdown(signum, _frame):
        raise KeyboardInterrupt
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, _shutdown)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log("shutting down: restoring lights")
        with engine.lock:          # stop the worker; this thread does the restore
            engine.pending = None
            engine.closing = True
        time.sleep(engine.period + 0.1)
        for light in lights:
            light.restore()


if __name__ == "__main__":
    main()
