// Looks for different kinds of content, and "Auto", which picks one from the video's title
// and its sound. Pure functions: used by content.js and popup.js, and by test_presets.js in Node.
//
// Auto is a vibe detector, not real genre recognition: it reads how often beats land, how
// far the bass sits above the mids, and how much silence there is, plus words in the title.

var AmbientPresets = (() => {
  // beatColour: "off", "nudge" (hue leans ~25 deg on a beat), "flash" (jumps toward the
  // opposite colour on a beat, then fades back; also adds colour to white scenes).
  const PRESETS = {
    movie:     { label: "Movie",          saturationBoost: 1.1, smoothing: 0.75, audioStrength: 0.15, beatPunch: 0.15, beatColour: "off" },
    chill:     { label: "Chill / Lo-fi",  saturationBoost: 1.2, smoothing: 0.8,  audioStrength: 0.35, beatPunch: 0.25, beatColour: "off" },
    pop:       { label: "Pop",            saturationBoost: 1.4, smoothing: 0.5,  audioStrength: 0.6,  beatPunch: 0.6,  beatColour: "nudge" },
    party:     { label: "Party / EDM",    saturationBoost: 1.8, smoothing: 0.25, audioStrength: 0.8,  beatPunch: 1.0,  beatColour: "flash" },
    rock:      { label: "Rock",           saturationBoost: 1.5, smoothing: 0.4,  audioStrength: 0.7,  beatPunch: 0.85, beatColour: "off" },
    hiphop:    { label: "Hip-hop",        saturationBoost: 1.5, smoothing: 0.45, audioStrength: 0.7,  beatPunch: 0.9,  beatColour: "nudge" },
    classical: { label: "Classical",      saturationBoost: 1.0, smoothing: 0.85, audioStrength: 0.5,  beatPunch: 0.1,  beatColour: "off" },
  };
  const KEYS = ["saturationBoost", "smoothing", "audioStrength", "beatPunch", "beatColour"];

  // Words in a title, checked in this order (first match wins).
  const HINTS = [
    ["movie", /\b(trailer|teaser|movie|film|episode|scene|full match|highlights|podcast|interview|review|vlog)\b/i],
    ["chill", /\b(lo-?fi|chill(hop|out)?|ambient|sleep|study|relax(ing)?|calm|meditation|spa)\b/i],
    ["classical", /\b(classical|symphony|orchestra|piano|concerto|sonata|acoustic|jazz|opera|violin|cello)\b/i],
    ["party", /\b(edm|house|techno|trance|dubstep|drum ?(and|&|n) ?bass|dnb|rave|club|festival|dj set|bass boosted|hardstyle|electro)\b/i],
    ["hiphop", /\b(hip[ -]?hop|rap|trap|drill|r&b|rnb|freestyle|cypher)\b/i],
    ["rock", /\b(rock|metal|punk|grunge|guitar|live at|unplugged)\b/i],
    ["pop", /\b(official (music )?video|lyrics?|pop|remix|cover|song|music video|bollywood|k-?pop)\b/i],
  ];

  function titleHint(title) {
    for (const [name, re] of HINTS) if (re.test(title || "")) return name;
    return null;
  }

  // What Auto would pick from sound features (see window()) alone. Thresholds were set
  // from 10 s recordings of real YouTube tracks (bass lead / beats a minute):
  //   Afro House 15 dB / 126, lo-fi 11 / 72, hip-hop 9 / 72, Taylor Swift pop 6.5 / 120,
  //   movie trailer 6.1 / 156, AC/DC rock 4.8 / 114, Mozart piano 1.1 / 84 (notes, not beats).
  // "Bass lead" is how many dB the bass sits above the mids. It's a rough vibe reading:
  // the title hint, when there is one, wins.
  function fromSound(f) {
    if (f.silence > 0.35) return "movie";                         // speech, pauses, effects
    if (f.bassLead < 3) return "classical";                       // acoustic, little low end
    if (f.bassLead >= 12) return f.beatsPerMin >= 100 ? "party" : "hiphop";
    if (f.bassLead >= 10) return f.beatsPerMin < 95 ? "chill" : "party";
    if (f.bassLead >= 8) return f.beatsPerMin < 100 ? "hiphop" : "pop";
    if (f.bassLead < 5.5 && f.beatsPerMin >= 90) return "rock";    // guitars and mids lead
    return "pop";
  }

  // Combines the title hint and the sound. The title wins unless the sound says it isn't music.
  function classify(f, title) {
    const hint = titleHint(title);
    if (!f) return hint;
    const sound = fromSound(f);
    if (hint && !(sound === "movie" && hint !== "movie" && f.silence > 0.35)) return hint;
    return sound;
  }

  // Collects ~10 s of sound readings ({t, level, sub, bass, mid, treble (dB), beat})
  // and summarises them.
  function window(spanMs = 10000) {
    const samples = [];
    return {
      push(s) {
        samples.push(s);
        while (samples.length && s.t - samples[0].t > spanMs) samples.shift();
      },
      // null until there's enough to judge (6 s)
      features() {
        if (samples.length < 2 || samples[samples.length - 1].t - samples[0].t < 6000) return null;
        const n = samples.length, span = (samples[n - 1].t - samples[0].t) / 60000;
        const levels = samples.map((s) => s.level);
        const mean = levels.reduce((a, b) => a + b, 0) / n;
        const peak = Math.max(...levels, 1e-6);
        const sd = Math.sqrt(levels.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
        const beats = samples.filter((s) => s.beat).map((s) => s.t);
        const gaps = beats.slice(1).map((t, i) => t - beats[i]).sort((a, b) => a - b);
        const median = gaps.length ? gaps[gaps.length >> 1] : 0;
        let low = 0, mid = 0;
        for (const s of samples) { low += (s.sub + s.bass) / 2; mid += s.mid; }
        return {
          bpm: median ? Math.round(60000 / median) : 0,
          beatsPerMin: beats.length / span,
          bassLead: (low - mid) / n,
          dynamics: mean ? sd / mean : 0,
          silence: levels.filter((l) => l < peak * 0.05).length / n,
        };
      },
    };
  }

  // Auto's choice with patience: a new kind must win 3 checks in a row (~3 s), and
  // after a switch it holds for at least 8 s, so the look doesn't jump around mid-song.
  function chooser() {
    let current = null, candidate = null, streak = 0, since = -1e9;
    return {
      update(kind, nowMs) {
        if (!kind) return current || "pop";
        if (!current) { current = kind; since = nowMs; return current; }
        if (kind === current) { candidate = null; streak = 0; return current; }
        streak = kind === candidate ? streak + 1 : 1;
        candidate = kind;
        if (streak >= 3 && nowMs - since >= 8000) { current = kind; since = nowMs; streak = 0; candidate = null; }
        return current;
      },
      get current() { return current; },
    };
  }

  // The settings content.js should use: a preset's look over the user's own settings
  // (their brightness range, rate and on/off switches are always kept).
  function effective(settings, kind) {
    const name = settings.preset === "auto" ? kind || "pop" : settings.preset;
    const p = PRESETS[name];
    if (!p) return { ...settings, beatPunch: settings.beatPunch ?? settings.audioStrength, beatColour: settings.beatColour || "off", look: "custom" };
    const out = { ...settings, look: name };
    for (const k of KEYS) out[k] = p[k];
    return out;
  }

  return { PRESETS, KEYS, titleHint, fromSound, classify, window, chooser, effective };
})();

if (typeof module !== "undefined") module.exports = AmbientPresets;
