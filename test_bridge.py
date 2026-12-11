"""Tests for the bridge's decisions (no lights needed).  Run: .venv/bin/python -m unittest test_bridge"""
import time
import unittest

import ambient_bridge as ab


def parse(value: str) -> dict:
    """Decode a control_data string."""
    nums = [int(value[i:i + 4], 16) for i in range(1, 21, 4)]
    return dict(fade=value[0] == "1", h=nums[0], s=nums[1], v=nums[2], bright=nums[3], temp=nums[4])


class ControlData(unittest.TestCase):
    def test_format(self):
        self.assertEqual(ab.control_value(True, 240, 1000, 800), "100f003e8032000000000")
        self.assertEqual(len(ab.control_value(False, bright=500, temp=300)), 21)

    def test_colour_fades(self):
        value, white = ab.plan_control(255, 0, 0, 0.8, beat=False, in_white=False)
        c = parse(value)
        self.assertFalse(white)
        self.assertTrue(c["fade"])
        self.assertEqual((c["h"], c["s"], c["v"], c["bright"]), (0, 1000, 800, 0))

    def test_beat_jumps(self):
        value, _ = ab.plan_control(0, 0, 255, 1.0, beat=True, in_white=False)
        self.assertFalse(parse(value)["fade"])

    def test_pale_scene_uses_white_leds(self):
        value, white = ab.plan_control(230, 225, 215, 0.6, beat=False, in_white=False, real_white=True)
        c = parse(value)
        self.assertTrue(white)
        self.assertEqual((c["h"], c["s"], c["v"]), (0, 0, 0))
        self.assertEqual(c["bright"], 600)

    def test_white_is_warm_or_cool_to_match(self):
        warm = parse(ab.plan_control(255, 235, 215, 0.6, False, False, True)[0])["temp"]
        cool = parse(ab.plan_control(228, 238, 255, 0.6, False, False, True)[0])["temp"]
        self.assertLess(warm, cool)

    def test_hysteresis(self):
        pale = (255, 222, 205)  # saturation ~0.2: between the two thresholds
        self.assertFalse(ab.plan_control(*pale, 0.6, False, in_white=False, real_white=True)[1])  # stays colour
        self.assertTrue(ab.plan_control(*pale, 0.6, False, in_white=True, real_white=True)[1])    # stays white

    def test_mixed_white_by_default(self):
        value, white = ab.plan_control(230, 225, 215, 0.6, beat=False, in_white=False)
        self.assertFalse(white)
        c = parse(value)
        self.assertEqual(c["bright"], 0)       # white LEDs off
        self.assertLess(c["s"], 150)           # a pale mix from the colour LEDs
        self.assertEqual(c["v"], 600)

    def test_black_scene_goes_dark(self):
        c = parse(ab.plan_control(255, 0, 0, 0.0, False, False)[0])
        self.assertEqual(c["v"], 0)
        self.assertEqual(parse(ab.plan_control(255, 0, 0, 0.004, False, False)[0])["v"], 4)


class Restore(unittest.TestCase):
    def test_white_state(self):
        c = parse(ab.control_for_saved({"20": True, "21": "white", "22": 800, "23": 340}))
        self.assertEqual((c["bright"], c["temp"], c["s"]), (800, 340, 0))
        self.assertTrue(c["fade"])

    def test_colour_state(self):
        c = parse(ab.control_for_saved({"20": True, "21": "colour", "24": "00f003e80258"}))
        self.assertEqual((c["h"], c["s"], c["v"]), (240, 1000, 600))

    def test_unknown_state(self):
        self.assertIsNone(ab.control_for_saved({"20": True, "21": "scene"}))

    def test_restoring_white_leaves_out_colour(self):
        self.assertNotIn("24", ab._restore_values({"20": True, "21": "white", "22": 800, "24": "x"}))


class FakeLight:
    name, mode = "fake", "rgb"

    def __init__(self):
        self.got = []

    def apply(self, r, g, b, v, beat=False):
        self.got.append(beat)

    def restore(self):
        pass


class EngineBeats(unittest.TestCase):
    def test_beat_survives_being_replaced_before_sending(self):
        light = FakeLight()
        e = ab.Engine([light], max_hz=2, idle_timeout=10)
        time.sleep(0.05)
        e.submit(1, 2, 3, 0.5, beat=True)
        e.submit(4, 5, 6, 0.5, beat=False)    # arrives before the worker sends
        time.sleep(0.7)
        e.closing = True
        self.assertIn(True, light.got)


if __name__ == "__main__":
    unittest.main()
