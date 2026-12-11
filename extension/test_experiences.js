// Checks song experiences.  Run: node extension/test_experiences.js
const E = require("./experiences.js");
const assert = require("assert");
let passed = 0;
function test(name, fn) { fn(); passed++; console.log("ok  ", name); }
const ID = "YykjpeuMNEk", exp = E.EXPERIENCES[ID];

test("video id from watch, playlist, short, embed and youtu.be links", () => {
  assert.strictEqual(E.videoId(`https://www.youtube.com/watch?v=${ID}&list=RD${ID}&start_radio=1`), ID);
  assert.strictEqual(E.videoId(`https://youtu.be/${ID}`), ID);
  assert.strictEqual(E.videoId(`https://www.youtube.com/embed/${ID}`), ID);
  assert.strictEqual(E.videoId("https://example.com/watch?v=abc"), null);
});
test("found only for the right video at the right length (not during an ad)", () => {
  assert(E.find(`https://www.youtube.com/watch?v=${ID}`, 260.66));
  assert.strictEqual(E.find(`https://www.youtube.com/watch?v=${ID}`, 15), null);
  assert.strictEqual(E.find("https://www.youtube.com/watch?v=other", 260.66), null);
});
test("every experience is well formed", () => {
  for (const [id, x] of Object.entries(E.EXPERIENCES)) {
    assert(x.title && x.duration > 0, id);
    assert.strictEqual(x.sections[0].at, 0, `${id} starts at 0`);
    x.sections.forEach((s, i) => {
      assert(s.name, `${id} section ${i} name`);
      if (i) assert(s.at > x.sections[i - 1].at, `${id} sections in order at ${s.at}`);
      assert(["picture", "palette", "mix", undefined].includes(s.colour), s.colour);
      if (s.colour === "palette" || s.colour === "mix") assert(s.palette && s.palette.length, `${s.name} palette`);
      for (const c of s.palette || []) assert(/^#[0-9a-f]{6}$/i.test(c), c);
      assert((s.lo ?? 0) <= (s.hi ?? 1));
    });
    for (const m of x.moments || []) assert(["burst", "blackout"].includes(m.kind) && m.at < x.duration);
  }
});
test("sections follow the song", () => {
  assert.strictEqual(E.sectionAt(exp, 5).name, "Street intro");
  assert.strictEqual(E.sectionAt(exp, 100).name, "Chorus: Holi");
  assert.strictEqual(E.sectionAt(exp, 220).name, "Final chorus");
});
test("palette steps on beats, every N beats", () => {
  const p = E.player(exp), seen = new Set();
  for (let i = 0; i < 12; i++) seen.add(JSON.stringify(p.update(90 + i * 0.6, true).colour));
  assert(seen.size >= 5, seen.size);                          // HOLI, every 2 beats
  const v = E.player(exp); const a = v.update(25, true).mixColour, b = v.update(25.6, true).mixColour;
  assert.deepStrictEqual(a, b);                               // verse waits 8 beats
});
test("without sound the palette still moves on the song's tempo", () => {
  const p = E.player(exp), seen = new Set();
  for (let t = 90; t < 100; t += 0.1) seen.add(JSON.stringify(p.update(t, false).colour));
  assert(seen.size >= 4, seen.size);
});
test("drops burst to full and fade; the blackout dips to dark", () => {
  const m = E.momentAt(exp, 86.01);
  assert(m && m.kind === "burst");
  assert(E.momentLevel(m, 0.3) > 0.95);
  assert(Math.abs(E.momentLevel(E.momentAt(exp, 86.69), 0.3) - 0.3) < 0.01);
  assert(E.momentLevel(E.momentAt(exp, 204.0), 0.8) < 0.1);
  assert.strictEqual(E.momentAt(exp, 120), null);
});
test("hex colours convert", () => {
  assert.deepStrictEqual(E.hexToHs("#ff0000"), { h: 0, s: 1 });
  assert.strictEqual(E.hexToHs("#ffffff").s, 0);
});
test("never changes colour twice in a blink", () => {
  for (const [id, x] of Object.entries(E.EXPERIENCES)) {
    const p = E.player(x); let last = null, lastT = -1, fastest = 99;
    for (let t = 0; t < x.duration; t += 0.02) {
      const n = Math.round(t / 0.02);
      const beat = Math.abs((t % (60 / x.bpm)) - 0.01) < 0.011 || n % 37 === 0;   // the beat plus stray hits
      const before = E.sectionAt(x, t - 0.02), sc = p.update(t, beat), key = JSON.stringify(sc.colour || sc.mixColour);
      if (key !== last) {
        if (last !== null && sc.section === before) fastest = Math.min(fastest, t - lastT);   // not a section change
        last = key; lastT = t;
      }
    }
    assert(fastest > 0.25, `${id}: ${fastest.toFixed(2)} s`);
  }
});
console.log(`\n${passed} passed`);
