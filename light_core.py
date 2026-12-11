"""Shared logic for controlling Tuya-based smart lights (Wipro Next, Smart Life, ...) over the local network.

Reads devices.json (and snapshot.json, if present) written by `python -m tinytuya wizard`.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import tinytuya

PROJECT_DIR = Path(os.environ.get("GLOWBEAT_DIR") or os.environ.get("WIPRO_LIGHTS_DIR") or Path(__file__).resolve().parent)
DEVICES_FILE = PROJECT_DIR / "devices.json"    # from the tinytuya wizard: id, name, key
SNAPSHOT_FILE = PROJECT_DIR / "snapshot.json"  # from the wizard's local scan: ip, version

# Wipro battens tune between these colour temperatures
MIN_KELVIN, MAX_KELVIN = 2700, 6500

NAMED_COLOURS = {
    "red": (255, 0, 0), "green": (0, 255, 0), "blue": (0, 0, 255),
    "yellow": (255, 200, 0), "orange": (255, 100, 0), "purple": (128, 0, 255),
    "pink": (255, 60, 150), "magenta": (255, 0, 255), "cyan": (0, 255, 255),
    "teal": (0, 180, 160), "lime": (150, 255, 0), "violet": (180, 0, 255),
}

_cache: dict[str, tinytuya.BulbDevice] = {}


def _load_json(path: Path):
    if not path.exists():
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_lights() -> list[dict]:
    """Return [{id, name, key, ip, version}] for every device the wizard found."""
    devices = _load_json(DEVICES_FILE)
    if not devices:
        raise RuntimeError(
            f"No {DEVICES_FILE.name} found in {PROJECT_DIR}. "
            "Run `python -m tinytuya wizard` in this folder first (see README)."
        )
    snapshot = _load_json(SNAPSHOT_FILE) or {}
    scanned = {d.get("id"): d for d in snapshot.get("devices", [])}

    lights = []
    for d in devices:
        s = scanned.get(d["id"], {})
        lights.append({
            "id": d["id"],
            "name": d.get("name") or d["id"],
            "key": d.get("key", ""),
            "ip": d.get("ip") or s.get("ip") or "Auto",
            "version": float(d.get("version") or s.get("ver") or 3.3),
            # DP number -> function code (e.g. "28": "control_data"), from the wizard's mapping
            "codes": {k: (v or {}).get("code") for k, v in (d.get("mapping") or {}).items()},
        })
    return lights


def resolve(target: str | None) -> list[dict]:
    """Match lights by name (case-insensitive, partial) or id. None/'all' = every light."""
    lights = load_lights()
    if not target or target.lower() == "all":
        return lights
    t = target.lower()
    exact = [l for l in lights if l["name"].lower() == t or l["id"] == target]
    if exact:
        return exact
    partial = [l for l in lights if t in l["name"].lower()]
    if not partial:
        names = ", ".join(l["name"] for l in lights)
        raise ValueError(f"No light matches '{target}'. Known lights: {names}")
    return partial


def _bulb(light: dict) -> tinytuya.BulbDevice:
    b = _cache.get(light["id"])
    if b is None:
        b = tinytuya.BulbDevice(
            light["id"], address=light["ip"], local_key=light["key"], version=light["version"]
        )
        b.set_socketPersistent(True)
        b.set_socketRetryLimit(2)
        b.status()  # lets tinytuya detect the bulb type (white-only vs colour)
        _cache[light["id"]] = b
    return b


def _check(result, light: dict, action: str) -> str:
    if isinstance(result, dict) and result.get("Error"):
        _cache.pop(light["id"], None)  # force a fresh connection next time
        return f"{light['name']}: {action} failed ({result.get('Error')})"
    return f"{light['name']}: {action}"


def parse_colour(colour: str) -> tuple[int, int, int]:
    c = colour.strip().lower()
    if c in NAMED_COLOURS:
        return NAMED_COLOURS[c]
    c = c.lstrip("#")
    if len(c) == 6:
        try:
            return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]
        except ValueError:
            pass
    raise ValueError(
        f"Unknown colour '{colour}'. Use a hex code like #ff8800 or one of: "
        + ", ".join(sorted(NAMED_COLOURS))
    )


def kelvin_to_pct(kelvin: int) -> int:
    k = max(MIN_KELVIN, min(MAX_KELVIN, kelvin))
    return round((k - MIN_KELVIN) * 100 / (MAX_KELVIN - MIN_KELVIN))


# ---- actions ---------------------------------------------------------------

def list_lights() -> list[str]:
    return [f"{l['name']}  (id {l['id']}, ip {l['ip']})" for l in load_lights()]


def status(target: str | None = None) -> list[str]:
    out = []
    for l in resolve(target):
        try:
            st = _bulb(l).state()
        except Exception as e:  # network errors etc.
            out.append(f"{l['name']}: unreachable ({e})")
            continue
        if isinstance(st, dict) and st.get("Error"):
            out.append(f"{l['name']}: unreachable ({st['Error']})")
        else:
            out.append(f"{l['name']}: {json.dumps(st)}")
    return out


def _each(target, action_name, fn) -> list[str]:
    out = []
    for l in resolve(target):
        try:
            out.append(_check(fn(_bulb(l)), l, action_name))
        except Exception as e:
            _cache.pop(l["id"], None)
            out.append(f"{l['name']}: {action_name} failed ({e})")
    return out


def turn_on(target=None):
    return _each(target, "turned on", lambda b: b.turn_on())


def turn_off(target=None):
    return _each(target, "turned off", lambda b: b.turn_off())


def set_brightness(percent: int, target=None):
    p = max(1, min(100, int(percent)))
    return _each(target, f"brightness {p}%", lambda b: b.set_brightness_percentage(p))


def set_white(kelvin: int, brightness: int = 100, target=None):
    pct = kelvin_to_pct(int(kelvin))
    br = max(1, min(100, int(brightness)))
    return _each(
        target, f"white {kelvin}K at {br}%",
        lambda b: b.set_white_percentage(brightness=br, colourtemp=pct),
    )


def set_colour(colour: str, brightness: int | None = None, target=None):
    r, g, bl = parse_colour(colour)

    def do(b):
        res = b.set_colour(r, g, bl)
        if brightness is not None and not (isinstance(res, dict) and res.get("Error")):
            res = b.set_brightness_percentage(max(1, min(100, int(brightness))))
        return res

    out = _each(target, f"colour {colour}", do)
    return [
        line + "  (if this is a white-only CCT batten, it can't show colours)"
        if "failed" in line else line
        for line in out
    ]
