const fmt = {
  maxBrightness: (v) => `${v}%`,
  minBrightness: (v) => `${v}%`,
  saturationBoost: (v) => `${Number(v).toFixed(1)}×`,
  smoothing: (v) => `${Math.round(v * 100)}%`,
  rateHz: (v) => `${v}/s`,
  audioStrength: (v) => `${Math.round(v * 100)}%`,
  beatPunch: (v) => `${Math.round(v * 100)}%`,
};
const LOOK = AmbientPresets.KEYS;            // sliders a preset controls
const CHOICES = [["auto", "Auto"], ...Object.entries(AmbientPresets.PRESETS).map(([k, p]) => [k, p.label.split(" /")[0]]), ["custom", "Custom"]];
let current = { ...AMBIENT_DEFAULTS };

function showLook(s) {
  const eff = AmbientPresets.effective(s, null);
  for (const k of Object.keys(fmt)) {
    const v = LOOK.includes(k) && s.preset !== "custom" && s.preset !== "auto" ? eff[k] : s[k];
    document.getElementById(k).value = v;
    document.getElementById(k + "Val").textContent = fmt[k](v);
  }
  document.getElementById("beatColour").value = s.preset !== "custom" && s.preset !== "auto" ? eff.beatColour : s.beatColour;
  for (const b of document.querySelectorAll("#presets button")) b.classList.toggle("on", b.dataset.k === s.preset);
  document.getElementById("presetNote").textContent =
    s.preset === "auto" ? "Picks a look from the video's title and sound." :
    s.preset === "custom" ? "Your own settings below." : "Move a slider below to make it your own.";
}

// Moving a look slider turns the current preset into Custom, starting from its values.
function toCustom(changes) {
  if (current.preset === "custom") return changes;
  const base = AmbientPresets.effective(current, null);
  const copy = {};
  if (base.look !== "custom") for (const k of LOOK) copy[k] = base[k];
  return { ...copy, ...changes, preset: "custom" };
}
function save(changes) {
  Object.assign(current, changes);
  chrome.storage.local.set(changes);
  showLook(current);
}

const box = document.getElementById("presets");
for (const [k, label] of CHOICES) {
  const b = document.createElement("button");
  b.textContent = label; b.dataset.k = k;
  b.addEventListener("click", () => save({ preset: k }));
  box.appendChild(b);
}

chrome.storage.local.get(AMBIENT_DEFAULTS, (s) => {
  current = s;
  document.getElementById("enabled").checked = s.enabled;
  document.getElementById("port").value = s.port;
  document.getElementById("audioSync").checked = s.audioSync;
  document.getElementById("songShows").checked = s.songShows;
  showLook(s);
  for (const k of Object.keys(fmt)) {
    const el = document.getElementById(k);
    el.addEventListener("input", () => {
      const v = Number(el.value);
      save(LOOK.includes(k) ? toCustom({ [k]: v }) : { [k]: v });
    });
  }
  document.getElementById("beatColour").addEventListener("change", (e) =>
    save(toCustom({ beatColour: e.target.value })));
});

document.getElementById("enabled").addEventListener("change", (e) =>
  chrome.storage.local.set({ enabled: e.target.checked }));
document.getElementById("audioSync").addEventListener("change", (e) =>
  chrome.storage.local.set({ audioSync: e.target.checked }));
document.getElementById("songShows").addEventListener("change", (e) =>
  chrome.storage.local.set({ songShows: e.target.checked }));
document.getElementById("port").addEventListener("change", (e) =>
  chrome.storage.local.set({ port: Number(e.target.value) || AMBIENT_DEFAULTS.port }));

function refresh() {
  chrome.runtime.sendMessage({ type: "health" }, (res) => {
    const dot = document.getElementById("dot");
    const bridge = document.getElementById("bridge");
    const lights = document.getElementById("lights");
    if (!res || !res.bridge || !Array.isArray(res.bridge.lights)) {
      dot.className = "dot bad";
      const other = res && res.error && res.error !== "Bridge not running";
      bridge.textContent = other ? "Bridge didn't accept the extension" : "Bridge not running";
      lights.textContent = other ? res.error : "Start it: python ambient_bridge.py";
    } else {
      dot.className = "dot ok";
      bridge.textContent = res.bridge.active ? "Syncing lights" : "Bridge connected";
      lights.textContent = res.bridge.lights.map((l) => `${l.name} (${l.mode})`).join(", ");
    }
    const st = res && res.status;
    document.getElementById("page").textContent =
      st && st.text ? (st.page ? `${st.page}: ${st.text}` : st.text) : "";
  });
}
refresh();
setInterval(refresh, 1500);
