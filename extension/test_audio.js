// Checks the beat and loudness tracker.  Run: node extension/test_audio.js
const A = require("./audio.js");
const assert = require("assert");
let passed = 0;
function test(name, fn) { fn(); passed++; console.log("ok  ", name); }

// Simulates readings every 20 ms. subAt(ms) gives the deep bass in dB, levelAt(ms) the loudness.
function run(seconds, subAt, levelAt = () => 0.2) {
  const t = A.tracker(), out = [];
  for (let ms = 0; ms < seconds * 1000; ms += 20) out.push({ ms, ...t.update(subAt(ms), levelAt(ms), ms) });
  return out;
}
const beats = (out) => out.filter((o) => o.beat).map((o) => o.ms);
// a kick every beat: bass ducks to -45 dB just before, hits -25 dB, then sits at -32
const kicks = (bpm) => (ms) => { const p = ms % (60000 / bpm); return p < 60 ? -25 - p / 20 : p > 60000 / bpm - 80 ? -45 : -32; };

test("real recording: Afro House track reads at about 125 BPM", () => {
  const rec = require("./test_audio_house.json");
  const t = A.tracker();
  const b = rec.rows.filter(([ms, sub]) => t.update(sub, 0.2, ms).beat).map(([ms]) => ms);
  const gaps = b.slice(1).map((x, i) => x - b[i]).sort((x, y) => x - y);
  const median = gaps[gaps.length >> 1], bpm = 60000 / median;
  assert(bpm > 110 && bpm < 140, `${b.length} beats, median gap ${median} ms`);
  assert(b.length >= 10, `${b.length} beats in 6.4 s`);
});
test("synthetic 120 BPM kicks", () => {
  const n = beats(run(10, kicks(120))).length;
  assert(n >= 18 && n <= 21, n);
});
test("synthetic 90 BPM kicks", () => {
  const n = beats(run(10, kicks(90))).length;
  assert(n >= 13 && n <= 16, n);
});
test("no beats in steady bass", () => assert.strictEqual(beats(run(5, () => -30)).length, 0));
test("no beats from small wobbles (under 6 dB)", () =>
  assert.strictEqual(beats(run(5, (ms) => -30 + 2 * Math.sin(ms / 50))).length, 0));
test("no beats in a quiet stretch far below the song's loud bass", () => {
  const out = run(8, (ms) => (ms < 1000 ? kicks(120)(ms) : -75 + (ms % 500 < 40 ? 10 : 0)));
  assert(beats(out).filter((ms) => ms > 2500).length === 0);
});
test("a pulse fades within about 0.3 s", () => {
  const out = run(3, (ms) => (ms >= 2000 && ms < 2060 ? -20 : -40));
  const i = out.findIndex((o) => o.beat);
  assert(i > 0 && out[i].pulse > 0.9, JSON.stringify(out[i]));
  assert(out[i + 15].pulse < 0.1, out[i + 15].pulse);   // 300 ms later
});
test("loudness is relative: a quiet video still reaches full", () => {
  const out = run(3, () => -30, () => 0.05);
  assert(out[out.length - 1].loud > 0.95);
});
test("a quiet passage after a loud one dims", () => {
  const out = run(6, () => -30, (ms) => (ms < 3000 ? 0.4 : 0.1));
  assert(out[out.length - 1].loud < 0.4, out[out.length - 1].loud);
});
test("mix: strength 0 and no punch is picture only", () => {
  assert.strictEqual(A.mix(0.4, { loud: 1, pulse: 1 }, 0, 0, 0.05, 1), 0.4);
});
test("mix: a beat lifts brightness toward max", () => {
  const calm = A.mix(0.4, { loud: 0.5, pulse: 0 }, 0.6, 0.6, 0.05, 1);
  const hit = A.mix(0.4, { loud: 0.5, pulse: 1 }, 0.6, 0.6, 0.05, 1);
  assert(hit > calm + 0.2 && hit <= 1, `${calm} ${hit}`);
});
test("mix: full punch hits max brightness on a beat even with gentle music", () => {
  assert.strictEqual(A.mix(0.3, { loud: 0.2, pulse: 1 }, 0.2, 1, 0.05, 0.9), 0.9);
});
test("mix stays within min and max brightness", () => {
  assert.strictEqual(A.mix(0, { loud: 0, pulse: 0 }, 1, 1, 0.2, 0.9), 0.2);
  assert.strictEqual(A.mix(1, { loud: 1, pulse: 1 }, 1, 1, 0.2, 0.9), 0.9);
});
test("bands: a bass-only spectrum is loud in sub and quiet in treble", () => {
  const f = new Float32Array(512).fill(-100);
  for (let i = 1; i <= 2; i++) f[i] = -20;            // ~43-86 Hz at 44.1 kHz, fft 1024
  const b = A.bands(f, 44100, 1024);
  assert(b.sub > -30 && b.treble < -95, JSON.stringify(b));
});
console.log(`\n${passed} passed`);
