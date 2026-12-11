#!/usr/bin/env python3
"""Command-line control for Tuya-based smart lights.

Examples:
  python light.py list
  python light.py on
  python light.py color red --light bedroom
  python light.py color "#ff8800" --brightness 40
  python light.py white 3000 --brightness 70
  python light.py brightness 25
  python light.py off --light all
"""
import argparse
import sys

import light_core as lc


def main() -> int:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--light", "-l", default="all",
                        help="light name (partial match) or id; default: all")
    p = argparse.ArgumentParser(description="Control Tuya-based smart lights on your Wi-Fi")
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("list", help="show lights found by the tinytuya wizard")
    sub.add_parser("status", parents=[common], help="show current state")
    sub.add_parser("on", parents=[common])
    sub.add_parser("off", parents=[common])

    b = sub.add_parser("brightness", parents=[common], help="set brightness 1-100")
    b.add_argument("percent", type=int)

    w = sub.add_parser("white", parents=[common], help=f"white light, {lc.MIN_KELVIN}-{lc.MAX_KELVIN} K")
    w.add_argument("kelvin", type=int)
    w.add_argument("--brightness", "-b", type=int, default=100)

    c = sub.add_parser("color", aliases=["colour"], parents=[common], help="RGB colour: name or #hex")
    c.add_argument("colour")
    c.add_argument("--brightness", "-b", type=int)

    a = p.parse_args()
    try:
        if a.cmd == "list":
            lines = lc.list_lights()
        elif a.cmd == "status":
            lines = lc.status(a.light)
        elif a.cmd == "on":
            lines = lc.turn_on(a.light)
        elif a.cmd == "off":
            lines = lc.turn_off(a.light)
        elif a.cmd == "brightness":
            lines = lc.set_brightness(a.percent, a.light)
        elif a.cmd == "white":
            lines = lc.set_white(a.kelvin, a.brightness, a.light)
        else:
            lines = lc.set_colour(a.colour, a.brightness, a.light)
    except (RuntimeError, ValueError) as e:
        print(e, file=sys.stderr)
        return 1
    print("\n".join(lines))
    return 1 if any("failed" in l or "unreachable" in l for l in lines) else 0


if __name__ == "__main__":
    sys.exit(main())
