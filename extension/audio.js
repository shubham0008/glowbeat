// Turns the video's sound into light: loudness sets a brightness level and drum hits
// (beats) make the light pulse. Pure functions: used by content.js in the browser and
// by test_audio.js in Node. The colour still comes from the picture (colour.js).
//
// Tuned on real YouTube audio sampled every ~20 ms with an AnalyserNode (fftSize 1024,
// smoothingTimeConstant 0) read with getFloatFrequencyData, i.e. in dB. Byte data
// (getByteFrequencyData) clips on loud music, which hides the kicks: don't use it here.

var AmbientAudio = (() => {
  const BEAT_MIN_DB = 6;      // a kick must lift the deep bass at least this much...
  const BEAT_K = 1;           // ...and more than this song's usual lift + K standard deviations
  const BEAT_LOOKBACK = 3;    // compared with the lowest of the last 3 readings (~60 ms)
  const BEAT_NEAR_PEAK = 18;  // ignore lifts far below the song's recent loudest bass (quiet bits)
  const BEAT_GAP_MS = 280;    // at most ~3.5 beats a second (~210 BPM)
  const PULSE_FADE_MS = 300;  // a pulse fades out over about this long

  // Mean power of a band of getFloatFrequencyData output, in dB.
  function bandDb(freqDb, sampleRate, fftSize, loHz, hiHz) {
    const hz = sampleRate / fftSize;
    const lo = Math.max(1, Math.floor(loHz / hz)), hi = Math.min(freqDb.length - 1, Math.ceil(hiHz / hz));
    let p = 0;
    for (let i = lo; i <= hi; i++) p += Math.pow(10, freqDb[i] / 10);
    return 10 * Math.log10(p / Math.max(1, hi - lo + 1) + 1e-12);
  }

  // Deep bass (kick drums), bass, mids and treble in dB.
  function bands(freqDb, sampleRate, fftSize) {
    return {
      sub: bandDb(freqDb, sampleRate, fftSize, 40, 100),
      bass: bandDb(freqDb, sampleRate, fftSize, 100, 160),
      mid: bandDb(freqDb, sampleRate, fftSize, 160, 2000),
      treble: bandDb(freqDb, sampleRate, fftSize, 2000, 8000),
    };
  }

  // Loudness (RMS, 0-1) of getFloatTimeDomainData output.
  function rms(samples) {
    let s = 0;
    for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
    return Math.sqrt(s / (samples.length || 1));
  }

  // Follows one video's sound. update(subDb, level, nowMs) returns {loud, pulse, beat}:
  // loud 0-1 relative to this video's recent peak (so quiet videos still react),
  // pulse 0-1 that jumps on a beat and fades, beat true on the reading a beat starts.
  function tracker() {
    let mean = 3, variance = 9, peakDb = -100, recent = [], lastBeat = -1e9, lastT = null;
    let peakLevel = 0.02, loudEnv = 0, pulse = 0;
    return {
      update(subDb, level, nowMs) {
        const dt = lastT === null ? 20 : Math.max(1, nowMs - lastT);
        lastT = nowMs;
        // loudness
        peakLevel = Math.max(level, peakLevel * Math.pow(0.997, dt / 80), 0.02);
        const loud = Math.min(1, level / peakLevel);
        loudEnv = loud > loudEnv ? loud : loudEnv + (loud - loudEnv) * (1 - Math.pow(0.75, dt / 80));
        // beats: a sudden lift of the deep bass over the last few readings
        peakDb = Math.max(subDb, peakDb - dt / 1000);                // forgets ~1 dB a second
        const rise = subDb - (recent.length ? Math.min(...recent) : subDb);
        recent.push(subDb);
        if (recent.length > BEAT_LOOKBACK) recent.shift();
        const threshold = Math.max(BEAT_MIN_DB, mean + BEAT_K * Math.sqrt(variance));
        const beat = rise > threshold && subDb > peakDb - BEAT_NEAR_PEAK && nowMs - lastBeat > BEAT_GAP_MS;
        if (beat) {
          lastBeat = nowMs;
          pulse = Math.max(pulse, Math.min(1, rise / 15));             // harder hits pulse brighter
        } else {
          pulse *= Math.exp(-dt / (PULSE_FADE_MS / 3));
        }
        const r = Math.max(0, rise);
        mean += (r - mean) * 0.02;
        variance += ((r - mean) ** 2 - variance) * 0.02;
        return { loud: loudEnv, pulse, beat };
      },
    };
  }

  // Brightness 0-1 for the light. vVideo: brightness from the picture. a: how much the
  // music's loudness sets the level, 0-1. punch: how far a beat lifts toward max, 0-1.
  // lo/hi: the user's min and max brightness (0-1).
  function mix(vVideo, sound, a, punch, lo, hi) {
    const vSound = lo + (hi - lo) * sound.loud;
    let v = vVideo * (1 - a) + vSound * a;
    v += (hi - v) * sound.pulse * punch;
    return Math.max(lo, Math.min(hi, v));
  }

  return { bandDb, bands, rms, tracker, mix };
})();

if (typeof module !== "undefined") module.exports = AmbientAudio;
