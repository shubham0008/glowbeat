#!/usr/bin/env python3
"""MCP server so Claude (Claude Desktop / Claude Code) can control your Tuya-based smart lights.

Claude runs this on your computer; the computer must be on the same Wi-Fi as the lights.
"""
from mcp.server.fastmcp import FastMCP

import light_core as lc

mcp = FastMCP("glowbeat")


def _run(fn, *args) -> str:
    try:
        return "\n".join(fn(*args))
    except (RuntimeError, ValueError) as e:
        return f"Error: {e}"


@mcp.tool()
def list_lights() -> str:
    """List the smart lights available, with their names."""
    return _run(lc.list_lights)


@mcp.tool()
def light_status(light: str = "all") -> str:
    """Get the current state (on/off, mode, brightness, colour) of a light or 'all'."""
    return _run(lc.status, light)


@mcp.tool()
def turn_on(light: str = "all") -> str:
    """Turn a light on. `light` is a name (partial match ok) or 'all'."""
    return _run(lc.turn_on, light)


@mcp.tool()
def turn_off(light: str = "all") -> str:
    """Turn a light off. `light` is a name (partial match ok) or 'all'."""
    return _run(lc.turn_off, light)


@mcp.tool()
def set_brightness(percent: int, light: str = "all") -> str:
    """Set brightness from 1 to 100 percent."""
    return _run(lc.set_brightness, percent, light)


@mcp.tool()
def set_white(kelvin: int, brightness: int = 100, light: str = "all") -> str:
    """Set white light. kelvin: 2700 (warm, cosy) to 6500 (cool daylight).
    Use ~2700 for evening/relaxing, ~4000 neutral, ~6000+ for focus/reading."""
    return _run(lc.set_white, kelvin, brightness, light)


@mcp.tool()
def set_color(color: str, brightness: int | None = None, light: str = "all") -> str:
    """Set an RGB colour: a hex code like '#ff8800' or a name
    (red, green, blue, yellow, orange, purple, pink, magenta, cyan, teal, lime, violet).
    Only works on RGB models (e.g. Garnet CCT+RGB); white-only battens will fail."""
    return _run(lc.set_colour, color, brightness, light)


if __name__ == "__main__":
    mcp.run()
