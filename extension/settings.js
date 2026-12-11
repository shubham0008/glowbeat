// Shared defaults (loaded by content script, popup and service worker).
var AMBIENT_DEFAULTS = {
  enabled: true,
  port: 8766,           // must match ambient_bridge.py --port
  rateHz: 10,           // max colour updates per second sent to the bridge (light drops commands above ~15)
  maxBrightness: 100,   // % at the brightest scenes
  minBrightness: 0,     // % floor for dark scenes (0 = off in black scenes)
  saturationBoost: 1.4, // >1 makes colours punchier on the light
  smoothing: 0.5,       // 0 = instant, 0.9 = very smooth/slow
  songShows: true,      // play a hand-made light show for videos that have one (experiences.js)
  audioSync: true,      // brightness also follows the music: loudness + pulses on beats
  audioStrength: 0.6,   // 0 = picture only, 1 = brightness driven by the music
  beatPunch: 0.6,       // how far a beat lifts the light toward max brightness
  beatColour: "off",    // off | nudge | flash: colour change on beats (Custom only)
  preset: "auto"        // auto | movie | chill | pop | party | rock | hiphop | classical | custom
};
