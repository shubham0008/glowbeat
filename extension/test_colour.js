// Checks the colour picker on synthetic 48x27 frames.  Run: node extension/test_colour.js
const C = require("./colour.js");
const assert = require("assert");

const W = 48, H = 27;
// regions: [[fraction of pixels, [r,g,b]], ...] filled top to bottom
function frame(regions) {
  const data = new Uint8ClampedArray(W * H * 4);
  let p = 0;
  for (const [frac, [r, g, b]] of regions) {
    const count = Math.round(frac * W * H);
    for (let i = 0; i < count && p < W * H; i++, p++) data.set([r, g, b, 255], p * 4);
  }
  for (; p < W * H; p++) data.set([0, 0, 0, 255], p * 4);
  return data;
}
const deg = (c) => Math.round(c.h * 360);
const hueNear = (c, d, tol = 12) => {
  const x = Math.abs(deg(c) - d) % 360;
  return Math.min(x, 360 - x) <= tol;
};
let passed = 0;
function test(name, fn) { fn(); passed++; console.log("ok  ", name); }

test("solid red is full red", () => {
  const c = C.analyse(frame([[1, [220, 20, 20]]]));
  assert(hueNear(c, 0), deg(c)); assert(c.s > 0.85, c.s);
});
test("red and blue halves pick one of them, not purple", () => {
  const c = C.analyse(frame([[0.55, [220, 20, 20]], [0.45, [20, 40, 220]]]));
  assert(hueNear(c, 0), `got ${deg(c)} deg`);
});
test("small vivid object in a grey scene gives a pale tint", () => {
  const c = C.analyse(frame([[0.08, [230, 30, 30]], [0.92, [120, 120, 120]]]));
  assert(hueNear(c, 0)); assert(c.s < 0.4 && c.s > 0.05, c.s);
});
test("grey scene goes white", () => {
  const c = C.analyse(frame([[1, [150, 150, 145]]]));
  assert(c.s < 0.05, c.s);
});
test("letterboxed green scene ignores the black bars", () => {
  const c = C.analyse(frame([[0.6, [30, 180, 60]]]));  // 40% black
  assert(hueNear(c, 133)); assert(c.s > 0.7, c.s);
});
test("hue band straddling red wraps around 0 degrees", () => {
  const c = C.analyse(frame([[0.5, [230, 20, 60]], [0.5, [230, 60, 20]]]));
  assert(hueNear(c, 0, 15), deg(c));
});
test("keeps the previous hue when the new one is only a little stronger", () => {
  const f = frame([[0.52, [20, 40, 220]], [0.48, [220, 20, 20]]]);
  const fresh = C.analyse(f);
  const red = C.analyse(frame([[1, [220, 20, 20]]]));
  const held = C.analyse(f, red.bin);
  assert(hueNear(fresh, 230, 15), deg(fresh));
  assert(hueNear(held, 0), deg(held));
});
test("switches when the new hue clearly dominates", () => {
  const red = C.analyse(frame([[1, [220, 20, 20]]]));
  const c = C.analyse(frame([[0.85, [20, 40, 220]], [0.15, [220, 20, 20]]]), red.bin);
  assert(hueNear(c, 230, 15), deg(c));
});
test("all-black frame is white and dark", () => {
  const c = C.analyse(frame([]));
  assert(c.s === 0 && c.l === 0);
});
test("blend goes the short way round the wheel", () => {
  const b = C.blend({ h: 0.95, s: 1, l: 0.5 }, { h: 0.05, s: 1, l: 0.5 }, 0.5);
  assert(b.h < 0.02 || b.h > 0.98, b.h);
});
test("blend from white jumps to the new hue", () => {
  const b = C.blend({ h: 0.6, s: 0, l: 0.5 }, { h: 0.1, s: 1, l: 0.5 }, 0.3);
  assert(Math.abs(b.h - 0.1) < 1e-9 && Math.abs(b.s - 0.3) < 1e-9);
});
test("pale full-screen colour keeps its saturation", () => {
  const c = C.analyse(frame([[1, [167, 150, 202]]]));   // lavender, s = 0.26
  assert(hueNear(c, 260)); assert(Math.abs(c.s - 0.26) < 0.03, c.s);
});
test("mid-saturation pink stays pink", () => {
  const c = C.analyse(frame([[1, [239, 91, 167]]]));    // s = 0.62
  assert(hueNear(c, 329)); assert(Math.abs(c.s - 0.62) < 0.03, c.s);
});
test("level: dark scenes stay near zero, bright ones reach max", () => {
  assert(C.level(0, 0, 1) === 0);
  assert(C.level(0.05, 0, 1) < 0.01, C.level(0.05, 0, 1));
  assert(C.level(0.1, 0, 1) < 0.03, C.level(0.1, 0, 1));
  const mid = C.level(0.35, 0, 1); assert(mid > 0.15 && mid < 0.3, mid);
  assert(C.level(0.85, 0, 1) === 1);
});
test("level: stays within the user's min and max", () => {
  assert.strictEqual(C.level(0, 0.2, 0.9), 0.2);
  assert(Math.abs(C.level(1, 0.2, 0.9) - 0.9) < 1e-9);
});
console.log(`\n${passed} passed`);
