// Finds the video that's playing on the page, samples its colours and sends them
// to the service worker, which forwards them to the local bridge.
(() => {
  if (window.__glowbeat) return;
  window.__glowbeat = true;

  const W = 48, H = 27;                 // tiny sample: fast and plenty for an average colour
  const SAMPLE_MS = 80;                 // ~12 samples/s, smoothed, then sent at settings.rateHz
  const KEEPALIVE_MS = 1500;            // bridge restores lights after ~4 s of silence
  const STOP_AFTER_MS = 2500;           // no playing video for this long -> stop
  const MIN_AREA = 200 * 112;           // ignore thumbnails / hover previews

  let settings = { ...AMBIENT_DEFAULTS };
  chrome.storage.local.get(AMBIENT_DEFAULTS, (s) => { settings = s; });
  chrome.storage.onChanged.addListener((changes) => {
    for (const k in changes) settings[k] = changes[k].newValue;
    if (!settings.enabled) stopSync();
  });

  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  const blocked = new WeakSet();        // cross-origin videos we can't read

  // ---- sound (audio.js) --------------------------------------------------
  // Tapping a video's sound reroutes it through an AudioContext. That is only safe when
  // the page may read the media: otherwise the browser would hand us silence AND mute the
  // video. So it's done only for same-origin / MediaSource (blob:) / CORS-enabled media,
  // and only once the page has had a click (so the context can run and sound isn't cut).
  let actx = null;
  const taps = new WeakMap();           // video -> {an, freq, time} or null (not tappable)
  let tracker = null, trackedVideo = null;
  let audioNote = "";

  function soundSafe(video) {
    const src = video.currentSrc || video.src;
    if (!src) return false;
    try {
      if (src.startsWith("blob:")) return new URL(src.slice(5)).origin === location.origin;
      if (new URL(src, location.href).origin === location.origin) return true;
    } catch (e) { return false; }
    return video.crossOrigin === "anonymous" || video.crossOrigin === "use-credentials";
  }

  function tapFor(video) {
    if (taps.has(video)) return taps.get(video);
    if (!soundSafe(video)) { audioNote = " (picture only: this player's sound can't be read)"; return null; }
    if (!(navigator.userActivation && navigator.userActivation.hasBeenActive)) {
      audioNote = " (click the page once to add music)";
      return null;                        // try again on a later tick
    }
    try {
      actx = actx || new AudioContext();
      if (actx.state !== "running") { actx.resume().catch(() => {}); return null; }
      const an = actx.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0;       // raw readings: smoothing blurs drum hits
      const src = actx.createMediaElementSource(video);
      src.connect(an);
      an.connect(actx.destination);       // keep the sound playing
      // dB readings: byte readings clip on loud music and hide the kicks
      const tap = { an, freq: new Float32Array(an.frequencyBinCount), time: new Float32Array(an.fftSize) };
      taps.set(video, tap);
      audioNote = "";
      return tap;
    } catch (e) {                         // e.g. the page already tapped this video itself
      taps.set(video, null);
      audioNote = " (picture only: sound already in use by the page)";
      return null;
    }
  }

  // The sound is read every 20 ms in its own loop: drum hits are short, and the picture
  // loop (80 ms) would miss many of them. A beat sends to the light at once.
  const LISTEN_MS = 20;
  let listenTap = null, heard = null, beatWaiting = false;
  setInterval(() => {
    if (!alive || !listenTap || !tracker) return;
    const now = performance.now();
    listenTap.an.getFloatFrequencyData(listenTap.freq);
    listenTap.an.getFloatTimeDomainData(listenTap.time);
    const bands = AmbientAudio.bands(listenTap.freq, actx.sampleRate, listenTap.an.fftSize);
    const level = AmbientAudio.rms(listenTap.time);
    heard = tracker.update(bands.sub, level, now);
    listening.push({ t: now, level, ...bands, beat: heard.beat });
    if (heard.beat) { beatWaiting = true; tick(); }
  }, LISTEN_MS);

  // {loud, pulse, beat} for this tick, or null when the sound isn't used. beat is true
  // once per beat, on the first tick after it.
  function hear(video) {
    if (!settings.audioSync || video.muted || video.volume === 0) { listenTap = null; return null; }
    const tap = tapFor(video);
    if (!tap) { listenTap = null; return null; }
    if (trackedVideo !== video) { tracker = AmbientAudio.tracker(); trackedVideo = video; heard = null; resetAuto(); }
    listenTap = tap;
    if (!heard) return null;
    const sound = { ...heard, beat: beatWaiting };
    beatWaiting = false;
    return sound;
  }

  // ---- presets (presets.js) ----------------------------------------------
  // Auto re-judges the kind of content once a second from the title and ~10 s of sound.
  let listening = AmbientPresets.window(), auto = AmbientPresets.chooser();
  let autoTitle = "", lastJudged = 0, kind = null;
  function resetAuto() {
    listening = AmbientPresets.window(); auto = AmbientPresets.chooser(); kind = null; lastJudged = 0;
  }
  function judge(now, heard) {
    if (document.title !== autoTitle) { autoTitle = document.title; resetAuto(); }  // new video
    if (now - lastJudged < 1000 && kind) return;
    lastJudged = now;
    const f = heard ? listening.features() : null;
    kind = auto.update(AmbientPresets.classify(f, autoTitle), now);
  }
  let syncing = false;
  let lastPlayingAt = 0;
  let smooth = null;                    // {h,s,l,bin}
  let lastSent = null, lastSentAt = 0;
  let darkSince = 0, lastStatus = "";
  let alive = true;

  function send(msg) {
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch (e) {                       // extension was reloaded: this script is orphaned
      alive = false;
      clearInterval(timer);
    }
  }

  function status(text) {
    if (text !== lastStatus) { lastStatus = text; send({ type: "status", text, page: location.hostname }); }
  }

  // A large video that is meant to be playing but has no frame yet (buffering, seeking).
  function isBuffering() {
    for (const v of document.querySelectorAll("video")) {
      if (v.paused || v.ended || blocked.has(v)) continue;
      const r = v.getBoundingClientRect();
      if (r.width * r.height >= MIN_AREA) return true;
    }
    return false;
  }

  function pickVideo() {
    let best = null, bestArea = MIN_AREA;
    for (const v of document.querySelectorAll("video")) {
      if (v.paused || v.ended || v.readyState < 2 || blocked.has(v)) continue;
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      if (area >= bestArea) { best = v; bestArea = area; }
    }
    return best;
  }

  // Dominant colour of the frame (see colour.js) plus overall scene brightness.
  function sample(video) {
    let data;
    try {
      ctx.drawImage(video, 0, 0, W, H);
      data = ctx.getImageData(0, 0, W, H).data;
    } catch (e) {
      blocked.add(video);
      status("Can't read this video (cross-origin). Try another site or player.");
      return null;
    }
    return AmbientColour.analyse(data, smooth ? smooth.bin : -1);
  }

  function toLight(c, look, sound) {
    let h = c.h, s = Math.min(1, c.s * look.saturationBoost);
    const pulse = sound ? sound.pulse : 0;
    if (look.beatColour === "nudge") h += 0.07 * pulse;          // lean ~25 deg on a beat
    if (look.beatColour === "flash") {                            // toward the opposite colour
      h += 0.45 * pulse;
      s = Math.max(s, 0.85 * pulse);                              // even in white scenes
    }
    const [r, g, b] = AmbientColour.hsvToRgb(h, s, 1);
    const lo = settings.minBrightness / 100, hi = settings.maxBrightness / 100;
    const v = AmbientColour.level(c.l, lo, hi);
    return { r, g, b, v: Math.round(v * 100) / 100 };
  }

  function stopSync() {
    listenTap = null;
    if (syncing) send({ type: "stop" });
    syncing = false;
    smooth = null; lastSent = null;
  }

  // The page is hidden both when the user switches tab (stop: they've moved on) and when
  // Chrome goes behind another app or is minimised (keep going: the video is still on).
  // Only the background script can tell these apart, so ask it whenever the page hides.
  let stillSelected = false;            // true, false, or "asking" until the answer comes
  function checkSelected() {
    if (document.visibilityState === "visible") { stillSelected = false; return; }
    stillSelected = "asking";
    try {
      chrome.runtime.sendMessage({ type: "selected" }, (r) => {
        if (chrome.runtime.lastError) return;
        stillSelected = !!(r && r.selected) && document.visibilityState !== "visible";
        tick();
      });
    } catch (e) { stillSelected = false; }   // extension reloaded
  }
  document.addEventListener("visibilitychange", checkSelected);

  let showExp = null, show = null;      // the song experience playing, if any
  function tick() {
    if (!alive) return;
    const hidden = document.visibilityState !== "visible";
    if (hidden && stillSelected === "asking") return;                 // keep the light as is
    if (!settings.enabled || (hidden && !stillSelected)) { stopSync(); return; }

    const video = pickVideo();
    const now = performance.now();
    if (!video) {
      if (syncing && isBuffering()) { lastPlayingAt = now; return; }  // hold the last colour
      if (syncing && now - lastPlayingAt > STOP_AFTER_MS) stopSync();
      return;
    }
    lastPlayingAt = now;

    const c = sample(video);
    if (!c) return;

    // DRM-protected players (Netflix, Prime, Hotstar...) hand the canvas black frames.
    if (c.l < 0.004) {
      darkSince = darkSince || now;
      if (now - darkSince > 6000) status("Frames are black: this player may be DRM-protected.");
    } else {
      darkSince = 0;
    }
    const sound = hear(video);
    judge(now, !!sound);
    const beatNow = sound && sound.beat;
    let look = AmbientPresets.effective(settings, kind);
    let lookName = look.look === "custom" ? "Custom" :
      AmbientPresets.PRESETS[look.look].label + (settings.preset === "auto" ? " (auto)" : "");

    // A song experience (experiences.js) takes over when this exact video is playing.
    let exp = settings.songShows ? AmbientExperiences.find(location.href, video.duration) : null;
    // Chrome stops drawing frames when its window is hidden: the picture freezes, so let
    // the music pick the colours until it's back in front (a song show carries on as is).
    if (!exp && hidden) exp = AmbientExperiences.MUSIC_ONLY;
    if (exp !== showExp) { showExp = exp; show = exp && AmbientExperiences.player(exp); }
    const scene = show ? show.update(video.currentTime, !!beatNow) : null;
    if (scene) {
      look = { ...look, ...scene.look };
      lookName = exp.title ? `Show: ${exp.title} · ${scene.section.name}` : `${lookName} · ${scene.section.name}`;
    }
    if (!darkSince) status((sound ? "Syncing to picture and music" : "Syncing" + (settings.audioSync ? audioNote : ""))
      + " · " + lookName);

    if (!smooth) smooth = { ...c };
    else {
      let a = 1 - look.smoothing;
      const cut = AmbientColour.hueJump(c, smooth) > 0.17 || Math.abs(c.l - smooth.l) > 0.35;
      if (cut) a = Math.max(a, 0.7);         // scene cut: catch up quickly
      smooth = AmbientColour.blend(smooth, c, a);
    }

    const moment = scene && scene.moment;
    const momentStart = !!moment && moment.kind === "burst" && moment.progress < 0.15;   // bursts jump; blackouts fade
    if (now - lastSentAt < 1000 / settings.rateHz && !beatNow && !momentStart) return;  // beats go out at once
    let target = smooth;
    if (scene && scene.colour) target = { ...smooth, h: scene.colour.h, s: scene.colour.s };
    if (scene && scene.mixColour) {
      const m = AmbientColour.blend(smooth, { ...smooth, ...scene.mixColour }, 0.5);
      target = { ...smooth, h: m.h, s: Math.max(smooth.s, m.s) };
    }
    const out = toLight(target, look, sound);
    const lo = settings.minBrightness / 100, hi = settings.maxBrightness / 100;
    if (scene && scene.colour) out.v = lo + (hi - lo) * 0.75;      // palette sections: the show sets the level, not the picture
    if (sound) out.v = AmbientAudio.mix(out.v, sound, look.audioStrength, look.beatPunch, lo, hi);
    if (scene) {
      const norm = hi > lo ? (out.v - lo) / (hi - lo) : 0;          // the section's own range
      out.v = lo + (hi - lo) * (scene.lo + (scene.hi - scene.lo) * norm);
      if (moment) {
        if (moment.colour && moment.progress < 0.4)             // flash, then fade in the section's colour
          [out.r, out.g, out.b] = AmbientColour.hsvToRgb(moment.colour.h, moment.colour.s, 1);
        out.v = lo + (hi - lo) * AmbientExperiences.momentLevel(moment, (out.v - lo) / Math.max(0.01, hi - lo));
      }
    }
    out.v = Math.round(out.v * 100) / 100;
    const changed = !lastSent ||
      Math.abs(out.r - lastSent.r) + Math.abs(out.g - lastSent.g) + Math.abs(out.b - lastSent.b) > 6 ||
      Math.abs(out.v - lastSent.v) >= 0.02;
    if (!changed && now - lastSentAt < KEEPALIVE_MS) return;

    send({ type: "color", ...out, beat: !!beatNow && (!scene || scene.jump || !scene.colour) || momentStart });
    syncing = true;
    lastSent = out; lastSentAt = now;
  }

  const timer = setInterval(tick, SAMPLE_MS);
  window.addEventListener("pagehide", stopSync);
})();
