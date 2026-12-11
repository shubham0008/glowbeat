// Song experiences: a hand-made light show for one particular video, timed to its
// sections (intro, verse, chorus, ...). When the playing video matches, each section
// sets its own look, where the colour comes from, a colour palette and a brightness
// range, and one-off "moments" (bursts, blackouts) fire at set times.
// Pure functions, used by content.js and tested by test_experiences.js.
//
// Section fields (all optional except at):
//   at       start, in seconds of the video
//   name     shown in the popup status
//   look     overrides of the preset fields (saturationBoost, smoothing, audioStrength,
//            beatPunch, beatColour)
//   colour   "picture" (follow the video), "palette" (step through palette),
//            "mix" (picture's brightness, leaning halfway to the palette colour)
//   palette  hex colours
//   every    step to the next palette colour every N beats (default 1)
//   jump     palette steps jump instead of fading (default false)
//   lo, hi   brightness range 0-1 within the user's own min/max
// Moment fields: at (seconds), kind "burst" (flash then fade) or "blackout", ms, colour.

var AmbientExperiences = (() => {
  const HOLI = ["#ff1f8e", "#ff7a00", "#ffd400", "#00c8c8", "#8a2be2", "#22cc44"];
  const WARM = ["#ff9a3c", "#ff5a6e", "#ffc04d"];
  const FIRE = ["#ff1a1a", "#ff6a00", "#ffb000", "#ff006e"];
  const NEON = ["#ff006e", "#00e5ff", "#ffe600", "#7a00ff", "#00ff6a"];
  const CRAZY = { saturationBoost: 1.9, smoothing: 0.15, audioStrength: 0.85, beatPunch: 1, beatColour: "off" };
  const BURSTING = { saturationBoost: 1.8, smoothing: 0.2, audioStrength: 0.8, beatPunch: 0.9, beatColour: "off" };

  // Keyed by YouTube video id. Times were measured from the track's own sound
  // (bass and loudness every 20 ms), so sections change where the music does.
  const EXPERIENCES = {
    // Coldplay - Hymn For The Weekend (Official Video): Holi colours on every drop.
    YykjpeuMNEk: {
      title: "Hymn For The Weekend", duration: 260.7, bpm: 90,
      sections: [
        { at: 0, name: "Street intro", colour: "picture", hi: 0.25,
          look: { smoothing: 0.85, audioStrength: 0.2, beatPunch: 0, beatColour: "off" } },
        { at: 13.5, name: "Drink from me", colour: "mix", palette: ["#ffb347", "#ff8c42"], every: 4, hi: 0.45,
          look: { smoothing: 0.8, audioStrength: 0.4, beatPunch: 0.1, beatColour: "off" } },
        { at: 23, name: "Verse", colour: "mix", palette: WARM, every: 8, hi: 0.6,
          look: { smoothing: 0.7, audioStrength: 0.5, beatPunch: 0.2, beatColour: "off" } },
        { at: 44.5, name: "Build", colour: "palette", palette: ["#ff5a6e", "#ff1f8e", "#ffc04d", "#ff7a00"], every: 4, hi: 0.8,
          look: { saturationBoost: 1.4, smoothing: 0.5, audioStrength: 0.6, beatPunch: 0.45, beatColour: "off" } },
        { at: 86, name: "Chorus: Holi", colour: "palette", palette: HOLI, every: 2, jump: true, look: BURSTING },
        { at: 129.5, name: "Breather", colour: "mix", palette: WARM, every: 8, hi: 0.45,
          look: { smoothing: 0.75, audioStrength: 0.4, beatPunch: 0.15, beatColour: "off" } },
        { at: 140.5, name: "Verse 2", colour: "palette", palette: WARM, every: 2, hi: 0.75,
          look: { smoothing: 0.5, audioStrength: 0.6, beatPunch: 0.5, beatColour: "off" } },
        { at: 161.5, name: "Chorus 2: Holi", colour: "palette", palette: HOLI, every: 2, jump: true, look: BURSTING },
        { at: 193.5, name: "Bridge", colour: "palette", palette: ["#5b2bd6", "#2b5bd6", "#8a2be2"], every: 4, lo: 0.05, hi: 0.5,
          look: { smoothing: 0.8, audioStrength: 0.7, beatPunch: 0.2, beatColour: "off" } },
        { at: 204.5, name: "Final chorus", colour: "palette", palette: [...HOLI, "#00e0d0"], every: 1, jump: true,  // every beat now
          look: { ...BURSTING, beatPunch: 1 } },
        { at: 236.5, name: "Outro", colour: "mix", palette: WARM, every: 8, hi: 0.45,
          look: { smoothing: 0.85, audioStrength: 0.5, beatPunch: 0.1, beatColour: "off" } },
        { at: 254, name: "End", colour: "mix", palette: ["#ff9a3c"], hi: 0.08,
          look: { smoothing: 0.9, audioStrength: 0.2, beatPunch: 0, beatColour: "off" } },
      ],
      moments: [
        { at: 86, kind: "burst", ms: 700, colour: "#ffffff" },        // first drop
        { at: 161.6, kind: "burst", ms: 700, colour: "#ffffff" },     // second drop
        { at: 203.6, kind: "blackout", ms: 800 },                      // a breath before...
        { at: 204.5, kind: "burst", ms: 900, colour: "#ffffff" },     // ...the final drop
      ],
    },

    // OAFF, Divyam Sodhi - BAALMAA (Between Flowers): ~132 BPM, three drops, each set up by
    // the bass cutting out. Colour jumps at most once a beat (~2.2 a second): no strobing.
    Xs8ldPVTNYc: {
      title: "BAALMAA", duration: 194.8, bpm: 132,
      sections: [
        { at: 0, name: "Petals", colour: "mix", palette: ["#ff3d7f", "#ffa500"], every: 8, hi: 0.35,
          look: { smoothing: 0.8, audioStrength: 0.4, beatPunch: 0.1, beatColour: "off" } },
        { at: 17.25, name: "Build", colour: "palette", palette: FIRE, every: 4, hi: 0.55,
          look: { smoothing: 0.55, audioStrength: 0.6, beatPunch: 0.35, beatColour: "off" } },
        { at: 25, name: "Build: rising", colour: "palette", palette: FIRE, every: 2, hi: 0.75,
          look: { smoothing: 0.4, audioStrength: 0.7, beatPunch: 0.6, beatColour: "off" } },
        { at: 32, name: "Drop 1", colour: "palette", palette: NEON, every: 1, jump: true, look: CRAZY },
        { at: 62, name: "Drop 1: harder", colour: "palette", palette: [...NEON, ...FIRE], every: 1, jump: true, look: CRAZY },
        { at: 92, name: "Breakdown", colour: "mix", palette: ["#3b1fd6", "#7a00ff"], every: 8, lo: 0, hi: 0.3,
          look: { smoothing: 0.8, audioStrength: 0.5, beatPunch: 0.15, beatColour: "off" } },
        { at: 96, name: "Rebuild", colour: "palette", palette: FIRE, every: 4, hi: 0.6,
          look: { smoothing: 0.5, audioStrength: 0.7, beatPunch: 0.5, beatColour: "off" } },
        { at: 104, name: "Rebuild: rising", colour: "palette", palette: FIRE, every: 2, jump: true, hi: 0.8,
          look: { smoothing: 0.35, audioStrength: 0.8, beatPunch: 0.8, beatColour: "off" } },
        { at: 108, name: "Drop 2", colour: "palette", palette: NEON, every: 1, jump: true, look: CRAZY },
        { at: 137, name: "Between flowers", colour: "mix", palette: ["#3ddc84", "#00c9a7", "#ff3d7f"], every: 4, hi: 0.5,
          look: { smoothing: 0.7, audioStrength: 0.6, beatPunch: 0.25, beatColour: "off" } },
        { at: 152, name: "Final drop", colour: "palette", palette: [...NEON, ...FIRE, "#3ddc84"], every: 1, jump: true,
          look: { ...CRAZY, saturationBoost: 2 } },
        { at: 182, name: "Cut", colour: "mix", palette: ["#ff3d7f"], lo: 0, hi: 0.03,
          look: { smoothing: 0.9, audioStrength: 0, beatPunch: 0, beatColour: "off" } },
      ],
      moments: [
        { at: 30.3, kind: "blackout", ms: 1600 },                     // the bass cuts out...
        { at: 32, kind: "burst", ms: 600, colour: "#ffffff" },        // ...drop 1
        { at: 60.3, kind: "blackout", ms: 1600 },
        { at: 62, kind: "burst", ms: 600, colour: "#ffffff" },
        { at: 106.7, kind: "blackout", ms: 1200 },
        { at: 108, kind: "burst", ms: 600, colour: "#ffffff" },       // drop 2
        { at: 150.5, kind: "blackout", ms: 1400 },
        { at: 152, kind: "burst", ms: 800, colour: "#ffffff" },       // final drop
        { at: 181.6, kind: "burst", ms: 500, colour: "#ff3d7f" },     // last hit, then dark
      ],
    },
  };

  // The YouTube video id in a page URL, or null.
  function videoId(url) {
    try {
      const u = new URL(url);
      if (/(^|\.)youtube\.com$/.test(u.hostname)) {
        if (u.searchParams.get("v")) return u.searchParams.get("v");
        const m = u.pathname.match(/^\/(embed|shorts|live)\/([\w-]{6,})/);
        return m ? m[2] : null;
      }
      if (u.hostname === "youtu.be") return u.pathname.slice(1) || null;
    } catch (e) { /* not a URL */ }
    return null;
  }

  // The experience for this page and video, or null. The duration check keeps it from
  // running during an ad that plays in the same player.
  function find(url, duration) {
    const id = videoId(url);
    const exp = id && EXPERIENCES[id];
    if (!exp || !(Math.abs(duration - exp.duration) < 3)) return null;
    return exp;
  }

  function sectionAt(exp, t) {
    let cur = exp.sections[0];
    for (const s of exp.sections) if (s.at <= t) cur = s;
    return cur;
  }

  // The moment playing at time t, with progress 0-1, or null.
  function momentAt(exp, t) {
    for (const m of exp.moments || []) {
      const p = (t - m.at) / ((m.ms || 600) / 1000);
      if (p >= 0 && p < 1) return { ...m, progress: p };
    }
    return null;
  }

  function hexToHs(hex) {
    const n = parseInt(hex.replace("#", ""), 16);
    const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h / 6, s: mx ? d / mx : 0 };
  }

  // Plays one experience. update(t, beat) returns what this instant should look like:
  // { section, look, colour: {h, s} or null (use the picture), mixColour, jump, lo, hi, moment }.
  // Without sound, palettes step on the song's tempo instead of detected beats.
  function player(exp) {
    let section = null, index = 0, beats = 0, lastStepT = -1;
    return {
      update(t, beat) {
        const s = sectionAt(exp, t);
        if (s !== section) { section = s; index = 0; beats = 0; lastStepT = t; }
        const pal = s.palette || [];
        const every = s.every || 1;
        if (pal.length) {
          const stepByTime = !beat && exp.bpm && t - lastStepT >= (60 / exp.bpm) * every * 1.5;
          if (beat) beats++;
          // a beat right after a tempo step would change colour twice in a blink: skip it
          const tooSoon = exp.bpm && t - lastStepT < 0.6 * (60 / exp.bpm);
          if ((beat && beats % every === 0 && !tooSoon) || stepByTime) { index = (index + 1) % pal.length; lastStepT = t; }
          if (t < lastStepT) lastStepT = t;                       // seeked backwards
        }
        const c = pal.length ? hexToHs(pal[index]) : null;
        const moment = momentAt(exp, t);
        return {
          section: s,
          look: s.look || {},
          colour: s.colour === "palette" ? c : null,
          mixColour: s.colour === "mix" ? c : null,
          jump: !!s.jump && !!beat,
          lo: s.lo ?? 0, hi: s.hi ?? 1,
          moment: moment && { ...moment, colour: moment.colour ? hexToHs(moment.colour) : null },
        };
      },
    };
  }

  // Brightness 0-1 during a moment: a burst flashes to full and fades back to v;
  // a blackout fades to dark, holds, and comes back.
  function momentLevel(moment, v) {
    if (!moment) return v;
    const p = moment.progress;
    if (moment.kind === "burst") return v + (1 - v) * Math.pow(1 - p, 2);
    if (moment.kind === "blackout") return v * Math.max(0, (Math.abs(2 * p - 1) - 0.6) / 0.4);  // dark for the middle 60%
    return v;
  }

  // Used while Chrome is in the background: the browser stops drawing video frames then,
  // so the picture freezes. Colours step through a palette on the beat instead.
  const MUSIC_ONLY = {
    title: "", duration: 0, bpm: 100,
    sections: [{ at: 0, name: "Colours from the music (Chrome is in the background)", colour: "palette",
      palette: ["#ff2d6f", "#ff8a00", "#ffd000", "#2bd96b", "#00b4ff", "#8a3bff"], every: 2 }],
  };

  return { EXPERIENCES, MUSIC_ONLY, videoId, find, sectionAt, momentAt, hexToHs, player, momentLevel };
})();

if (typeof module !== "undefined") module.exports = AmbientExperiences;
