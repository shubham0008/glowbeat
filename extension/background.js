// Forwards colours from content scripts to the local bridge (ambient_bridge.py).
// Runs in the extension's origin, so the host permission for 127.0.0.1 avoids CORS.
importScripts("settings.js");

let port = AMBIENT_DEFAULTS.port;
chrome.storage.local.get(AMBIENT_DEFAULTS, (s) => { port = s.port; });
chrome.storage.onChanged.addListener((c) => { if (c.port) port = c.port.newValue; });

let inFlight = false;
let queued = null;          // newest colour waiting while a request is in flight
let lastStatus = { text: "Waiting for a video to play", page: "" };
let bridgeError = null;

function request(path, body) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Glowbeat": "1" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function sendColor(c) {
  if (inFlight) {                          // latest value wins; never build a backlog
    queued = { ...c, beat: c.beat || !!(queued && queued.beat) };   // but don't lose a beat
    return;
  }
  inFlight = true;
  try {
    const res = await request("/color", c);
    bridgeError = res.ok ? null : `Bridge replied ${res.status}`;
  } catch (e) {
    bridgeError = "Bridge not running";
  } finally {
    inFlight = false;
    if (queued) { const q = queued; queued = null; sendColor(q); }
  }
}

// Only one tab/frame drives the lights at a time, so two videos (another window, an
// embedded player, a muted preview) can't fight over the colour or stop each other.
let owner = null;              // "tabId:frameId" of the video currently driving the lights
let ownerSeen = 0;
const OWNER_TIMEOUT_MS = 3000; // an owner that goes quiet this long can be replaced

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const who = sender.tab ? `${sender.tab.id}:${sender.frameId}` : "popup";
  if (msg.type === "color") {
    const now = Date.now();
    if (owner && owner !== who && now - ownerSeen < OWNER_TIMEOUT_MS) return;
    owner = who; ownerSeen = now;
    sendColor({ r: msg.r, g: msg.g, b: msg.b, v: msg.v, beat: !!msg.beat });
  } else if (msg.type === "stop") {
    if (owner && owner !== who) return;   // a different video stopped: not ours
    owner = null;
    queued = null;
    request("/stop", {}).catch(() => {});
  } else if (msg.type === "status") {
    if (owner && owner !== who) return;
    lastStatus = { text: msg.text, page: msg.page };
  } else if (msg.type === "selected") {
    // Is this tab still the selected tab of its window? A page is also "hidden" when Chrome
    // is behind another app or minimised; then the video is still on, so keep syncing.
    reply({ selected: !!(sender.tab && sender.tab.active) });
  } else if (msg.type === "health") {
    request("/health")
      .then((r) => r.json().then((h) => {
        // A bridge from another version refuses our header: say so instead of looking connected.
        if (!r.ok || !Array.isArray(h.lights)) {
          reply({ bridge: null, status: lastStatus, error: r.status === 403
            ? "Bridge and extension versions differ: update both, reload the extension, restart the bridge"
            : `Bridge replied ${r.status}` });
        } else {
          reply({ bridge: h, status: lastStatus, error: bridgeError });
        }
      }))
      .catch(() => reply({ bridge: null, status: lastStatus, error: "Bridge not running" }));
    return true; // async reply
  }
});
