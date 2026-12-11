// Picks the colour a light should show for one video frame.
// Pure functions: loaded by content.js in the browser and by test_colour.js in Node.
//
// Instead of averaging every pixel (which turns red + blue into purple and most
// scenes into grey), it builds a hue histogram weighted by how vivid each pixel is,
// takes the strongest hue band, and fades toward white when the scene has little colour.

var AmbientColour = (() => {
  const BINS = 24;            // 15 degrees per bin
  const MIN_MAX = 18;         // pixels darker than this (0-255) are black bars / shadows
  const NEUTRAL_SAT = 0.12;   // below this a pixel counts as grey/white
  const KEEP_RATIO = 0.75;    // keep the previous hue unless a new one is clearly stronger
  const COLOUR_GAIN = 2.5;    // how quickly a partly coloured scene reaches full saturation

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6; if (h < 0) h += 1;
    }
    return [h, max ? d / max : 0, max];
  }

  function hsvToRgb(h, s, v) {
    h = ((h % 1) + 1) % 1;
    const i = Math.floor(h * 6), f = h * 6 - i;
    const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }

  // data: RGBA bytes (ImageData.data). prevBin: the bin chosen last frame, or -1.
  // Returns {h, s, l, bin}: hue 0-1, saturation 0-1 for the light, scene luminance 0-1.
  function analyse(data, prevBin = -1) {
    const score = new Float64Array(BINS);   // vividness per hue bin
    const hx = new Float64Array(BINS), hy = new Float64Array(BINS);  // hue vectors
    const sSum = new Float64Array(BINS), vSum = new Float64Array(BINS);
    let lum = 0, valueSum = 0, n = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      n++;
      if (Math.max(r, g, b) < MIN_MAX) continue;
      const [h, s, v] = rgbToHsv(r, g, b);
      valueSum += v;
      if (s < NEUTRAL_SAT) continue;
      const w = s * s * v;                 // vivid, bright pixels dominate
      const k = Math.floor(h * BINS) % BINS;
      score[k] += w;
      hx[k] += Math.cos(h * 2 * Math.PI) * w;
      hy[k] += Math.sin(h * 2 * Math.PI) * w;
      sSum[k] += s * w;
      vSum[k] += v;
    }
    const l = n ? lum / n / 255 : 0;

    // A hue band is a bin plus its neighbours, so a colour split across a bin edge still wins.
    const band = (k) => score[(k + BINS - 1) % BINS] + score[k] + score[(k + 1) % BINS];
    let best = -1, bestScore = 0;
    for (let k = 0; k < BINS; k++) {
      const sc = band(k);
      if (sc > bestScore) { best = k; bestScore = sc; }
    }
    if (best < 0 || valueSum === 0) return { h: 0.08, s: 0, l, bin: -1 };  // no colour: white
    if (prevBin >= 0 && band(prevBin) >= KEEP_RATIO * bestScore) best = prevBin;  // no flicker

    let x = 0, y = 0, w = 0, ss = 0, area = 0;
    for (const k of [(best + BINS - 1) % BINS, best, (best + 1) % BINS]) {
      x += hx[k]; y += hy[k]; w += score[k]; ss += sSum[k]; area += vSum[k];
    }
    let h = Math.atan2(y, x) / (2 * Math.PI);
    if (h < 0) h += 1;
    // How much of the visible picture is this hue band (brightness-weighted area), 0-1.
    // A small coloured object in a grey scene gives a pale tint; a pale full-screen
    // colour keeps its own saturation.
    const share = Math.min(1, area / valueSum);
    const s = Math.min(1, (ss / w) * Math.min(1, share * COLOUR_GAIN));
    return { h, s, l, bin: best };
  }

  // Moves `cur` toward `target` by fraction a, going the short way round the hue wheel.
  function blend(cur, target, a) {
    let dh = target.h - cur.h;
    if (dh > 0.5) dh -= 1; else if (dh < -0.5) dh += 1;
    // When one side is nearly white its hue means little: jump straight to the new hue.
    const h = cur.s < 0.05 ? target.h : target.s < 0.05 ? cur.h : cur.h + dh * a;
    return {
      h: ((h % 1) + 1) % 1,
      s: cur.s + (target.s - cur.s) * a,
      l: cur.l + (target.l - cur.l) * a,
      bin: target.bin,
    };
  }

  // Hue distance 0-0.5 between two colours, counting only when both are coloured.
  function hueJump(a, b) {
    if (a.s < 0.25 || b.s < 0.25) return 0;
    const d = Math.abs(a.h - b.h);
    return Math.min(d, 1 - d);
  }

  // Light level 0-1 for a scene of average luma l (0-1), between the user's lo and hi.
  // Video luma is gamma-encoded but an LED's output is linear, and the eye sees low LED
  // levels as much brighter than they are, so dark scenes need a steep curve to look dark:
  // luma 0.05 -> 0.6%, 0.1 -> 2%, 0.2 -> 8%, 0.35 -> 21%, 0.5 -> 40%, 0.85+ -> full.
  function level(l, lo, hi) {
    const t = Math.min(1, 1.4 * Math.pow(Math.max(0, l), 1.8));
    return lo + (hi - lo) * t;
  }

  return { analyse, blend, hueJump, rgbToHsv, hsvToRgb, level, BINS };
})();

if (typeof module !== "undefined") module.exports = AmbientColour;
