#!/usr/bin/env python3
"""Shows, on the light, the difference between jumping and fading, and real white vs mixed white.
Stop the bridge first (the light accepts one connection at a time).  python demo_fade.py"""
import sys
import time

import light_core as lc

b = lc._bulb(lc.load_lights()[0])
before = {k: v for k, v in (b.status() or {}).get("dps", {}).items() if k in ("20", "21", "22", "23")}


def ctl(fade, h=0, s=0, v=0, bright=0, temp=0):
    """control_data (DP 28): 1 char change mode (0 direct, 1 gradient) + 5 x 4 hex digits."""
    b.set_value(28, f"{1 if fade else 0}{h:04x}{s:04x}{v:04x}{bright:04x}{temp:04x}", nowait=True)


def step(title, seconds=3):
    print(f"\n=== {title} ===", flush=True)
    for i in range(seconds, 0, -1):
        print(f"  starting in {i}...", flush=True)
        time.sleep(1)


try:
    step("1/4  JUMP: red and blue, switching every 0.7 s (watch for hard cuts)")
    for i in range(8):
        ctl(False, 0 if i % 2 == 0 else 230, 1000, 900)
        time.sleep(0.7)

    step("2/4  FADE: the same, but the light glides between them")
    for i in range(8):
        ctl(True, 0 if i % 2 == 0 else 230, 1000, 900)
        time.sleep(0.7)

    step("3/4  WHITE: first mixed from the colour LEDs, then the real white LEDs (2 s each, twice)")
    for _ in range(2):
        print("  mixed white (colour LEDs)", flush=True)
        ctl(True, 40, 120, 900)          # near-white made from red/green/blue
        time.sleep(2)
        print("  real white LEDs, neutral", flush=True)
        ctl(True, 0, 0, 0, 900, 500)
        time.sleep(2)

    step("4/4  SWITCHING: orange -> warm white -> blue -> cool white, 1 s each (watch for a blink)")
    for _ in range(2):
        ctl(True, 25, 1000, 900); time.sleep(1)
        ctl(True, 0, 0, 0, 900, 150); time.sleep(1)
        ctl(True, 230, 1000, 900); time.sleep(1)
        ctl(True, 0, 0, 0, 900, 850); time.sleep(1)
finally:
    print("\nDone: putting the light back.", flush=True)
    time.sleep(0.5)
    if before:
        b.set_multiple_values(before)
    sys.exit(0)
