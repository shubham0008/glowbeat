// Checks presets and Auto's choices.  Run: node extension/test_presets.js
const P = require("./presets.js");
const A = require("./audio.js");
const assert = require("assert");
let passed = 0;
function test(name, fn) { fn(); passed++; console.log("ok  ", name); }

test("title hints", () => {
  const cases = {
    "lofi hip hop radio - beats to relax/study to": "chill",
    "Martin Garrix - Animals (Official Video)": "pop",
    "Tomorrowland 2024 | Full DJ Set": "party",
    "Avengers: Endgame - Official Trailer": "movie",
    "Beethoven - Symphony No. 5": "classical",
    "Kendrick Lamar - HUMBLE. (Rap)": "hiphop",
    "Enter Sandman | Live Metal Concert": "rock",
    "Metallica - Enter Sandman (Live)": null,     // no genre word: Auto goes by the sound
    "Some random clip": null,
  };
  for (const [title, want] of Object.entries(cases)) assert.strictEqual(P.titleHint(title), want, title);
});

// sound features measured on real YouTube tracks (see presets.js)
const music = (o) => ({ bpm: 120, beatsPerMin: 120, bassLead: 6.5, dynamics: 0.4, silence: 0, ...o });
test("sound: Afro House (15 dB, 126/min) is party", () => assert.strictEqual(P.fromSound(music({ bassLead: 15, beatsPerMin: 126 })), "party"));
test("sound: lo-fi (11 dB, 72/min) is chill", () => assert.strictEqual(P.fromSound(music({ bassLead: 11, beatsPerMin: 72 })), "chill"));
test("sound: hip-hop (9 dB, 72/min) is hip-hop", () => assert.strictEqual(P.fromSound(music({ bassLead: 9, beatsPerMin: 72 })), "hiphop"));
test("sound: pop (6.5 dB, 120/min) is pop", () => assert.strictEqual(P.fromSound(music()), "pop"));
test("sound: AC/DC (4.8 dB, 114/min) is rock", () => assert.strictEqual(P.fromSound(music({ bassLead: 4.8, beatsPerMin: 114 })), "rock"));
test("sound: Mozart piano (1.1 dB) is classical", () => assert.strictEqual(P.fromSound(music({ bassLead: 1.1, beatsPerMin: 84 })), "classical"));
test("sound: lots of pauses is movie", () => assert.strictEqual(P.fromSound(music({ silence: 0.5 })), "movie"));
test("a trailer sounds like pop, but its title makes it movie", () => {
  assert.strictEqual(P.fromSound(music({ bassLead: 6.1, beatsPerMin: 156 })), "pop");
  assert.strictEqual(P.classify(music({ bassLead: 6.1, beatsPerMin: 156 }), "Love & War | Official Trailer"), "movie");
});
test("title wins over sound", () => assert.strictEqual(P.classify(music({ bassLead: 15 }), "lofi beats to study to"), "chill"));
test("...unless the sound is mostly pauses (a talk about EDM)", () =>
  assert.strictEqual(P.classify(music({ silence: 0.6 }), "Why EDM took over"), "movie"));
test("no title hint, no sound yet: no opinion", () => assert.strictEqual(P.classify(null, "clip"), null));

test("chooser waits ~3 s before switching and holds 8 s after", () => {
  const c = P.chooser();
  assert.strictEqual(c.update("pop", 0), "pop");
  assert.strictEqual(c.update("party", 9000), "pop");
  assert.strictEqual(c.update("party", 10000), "pop");
  assert.strictEqual(c.update("party", 11000), "party");
  assert.strictEqual(c.update("chill", 12000), "party");   // too soon after a switch
  assert.strictEqual(c.update("chill", 13000), "party");
  assert.strictEqual(c.update("chill", 14000), "party");
  assert.strictEqual(c.update("chill", 19500), "chill");
});
test("chooser ignores a one-off blip", () => {
  const c = P.chooser();
  c.update("pop", 0);
  for (const [k, t] of [["rock", 9000], ["pop", 10000], ["rock", 11000], ["pop", 12000]]) c.update(k, t);
  assert.strictEqual(c.current, "pop");
});

test("effective: a preset sets the look but keeps the user's brightness and rate", () => {
  const s = { preset: "party", saturationBoost: 1, smoothing: 0.9, audioStrength: 0.1, beatPunch: 0.1,
              beatColour: "off", minBrightness: 12, maxBrightness: 70, rateHz: 8 };
  const e = P.effective(s, null);
  assert.strictEqual(e.saturationBoost, 1.8); assert.strictEqual(e.beatColour, "flash");
  assert.strictEqual(e.minBrightness, 12); assert.strictEqual(e.maxBrightness, 70); assert.strictEqual(e.rateHz, 8);
});
test("effective: auto uses the detected kind, pop before it knows", () => {
  assert.strictEqual(P.effective({ preset: "auto" }, "chill").look, "chill");
  assert.strictEqual(P.effective({ preset: "auto" }, null).look, "pop");
});
test("effective: custom uses the user's own sliders", () => {
  const e = P.effective({ preset: "custom", smoothing: 0.33, beatPunch: 0.7, beatColour: "nudge" }, "party");
  assert.strictEqual(e.look, "custom"); assert.strictEqual(e.smoothing, 0.33); assert.strictEqual(e.beatColour, "nudge");
});
test("presets feel different: party punches harder and moves faster than chill", () => {
  const { party, chill, movie } = P.PRESETS;
  assert(party.beatPunch > chill.beatPunch && party.smoothing < chill.smoothing);
  assert(movie.audioStrength < chill.audioStrength);
});

test("window: the real Afro House recording reads as ~125 BPM", () => {
  const rec = require("./test_audio_house.json");
  const w = P.window(), tr = A.tracker();
  for (const [ms, sub] of rec.rows) {
    const s = tr.update(sub, 0.2, ms);
    w.push({ t: ms, level: 0.2, sub, bass: sub - 3, mid: sub - 15, treble: sub - 30, beat: s.beat });
  }
  const f = w.features();
  assert(f.bpm > 110 && f.bpm < 140, f.bpm);
  assert(Math.abs(f.bassLead - 13.5) < 0.01, f.bassLead);
});
test("window: no opinion before 6 s of sound", () => {
  const w = P.window();
  for (let t = 0; t < 5000; t += 20) w.push({ t, level: 0.2, sub: -30, bass: -32, mid: -40, treble: -55, beat: false });
  assert.strictEqual(w.features(), null);
});
console.log(`\n${passed} passed`);
