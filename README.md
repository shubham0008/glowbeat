# Glowbeat

[![Tests](https://github.com/shubham0008/glowbeat/actions/workflows/tests.yml/badge.svg)](https://github.com/shubham0008/glowbeat/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
![Chrome extension](https://img.shields.io/badge/Chrome-extension-4285F4?logo=googlechrome&logoColor=white)
![Python 3.10+](https://img.shields.io/badge/python-3.10%2B-3776AB?logo=python&logoColor=white)
![Local only](https://img.shields.io/badge/cloud-none-lightgrey)

**Turn the cheap smart lights you already own into a light show for your videos and music.**

Glowbeat makes Tuya-based Wi-Fi lights follow whatever is playing in your browser. That means
lights you can add to the Smart Life or Tuya Smart apps, which includes Wipro Next and many
other budget brands that use Tuya inside:

- **Colour follows the picture.** It samples the video ~12 times a second and picks the
  scene's main colour, fading smoothly between scenes.
- **Brightness follows the music.** Louder passages are brighter, and the light pulses on the kick drum.
  Beats are detected from the deep bass in real time.
- **Looks for every kind of video:** Movie, Chill, Pop, Party, Rock, Hip-hop, Classical, or
  **Auto**, which picks one from the title and the sound.
- **Song shows:** hand-timed light shows for specific songs that hit every drop. The first
  is Coldplay's *Hymn For The Weekend*, with Holi colours on every chorus.
- **Local only:** everything runs on your computer and your Wi-Fi. No cloud service is involved
  while it runs, and nothing leaves your network.

Plus a command-line tool and a Claude (MCP) server to control the lights by name.

<p align="center"><img src="docs/demo.gif" alt="A Wipro Next light batten changing colour on every beat as the Hymn For The Weekend chorus plays in Chrome" width="560"></p>
<p align="center"><sub>A real Wipro Next batten running the <i>Hymn For The Weekend</i> show: the build, then a white flash and Holi colours as the chorus starts. The video is in the top corner.</sub></p>

<p align="center"><img src="docs/how-it-works.svg" alt="Animated diagram: the video's colour and the music's beat flow from the browser through the bridge to the light" width="720"></p>

```
video in browser -> extension (picture + sound) -> bridge on 127.0.0.1 -> lights over Wi-Fi
```

**Status:** a working hobby project, tested on one light so far (a Wipro Next CCT+RGB batten).
Other Tuya lights should work: plain colour lights fall back to simpler commands. Reports of
what works on your lights are very welcome.

Glowbeat is an independent open-source project. It is not affiliated with or endorsed by Wipro,
Tuya or any other brand mentioned: their names only say which lights it works with.

## 1. Install

Run it on a laptop or desktop that is on the **same Wi-Fi network** as the lights.

```bash
git clone https://github.com/shubham0008/glowbeat.git
cd glowbeat
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

## 2. Get each light's local key (one-time setup)

Tuya lights only accept local commands signed with each light's own *local key*. Getting the keys is a one-time job through Tuya's free developer site. It's the fiddliest part of the setup, and it only needs doing once.

1. Go to https://iot.tuya.com and create a free account.
2. Go to **Cloud → Development → Create Cloud Project**. Choose **Smart Home** as the industry and the data center for your region (India, Europe, America, ...). Then open the project and make sure the **IoT Core** API service is subscribed. (The free trial is enough. You can extend it from the same page when it expires.)
3. In the project, go to **Devices → Link App Account → Add App Account**. This shows a QR code.
   - Scan it with the app your lights are paired to (in its "Me" tab, use the scan icon).
   - **If your brand's app (e.g. Wipro Next) can't scan it:** install the **Smart Life** app, reset the light (switch it on and off about 3 times until it blinks), and pair it in Smart Life instead. Then scan the QR with Smart Life. Note that this moves the light out of the brand's app.
4. Copy the project's **Access ID** and **Access Secret** from the Overview tab.
5. In this folder, run:

   ```bash
   python -m tinytuya wizard
   ```

   Enter the Access ID and Secret. Use your region code (`in` India, `eu` Europe, `us` America, `cn` China). When asked for a device ID, enter any device ID shown in the Tuya project. Say **yes** when it asks to scan the local network.

   This creates `devices.json` and `snapshot.json`. They contain your keys, so **keep them private**.

## 3. Test the script

```bash
python light.py list
python light.py on
python light.py white 2700 --brightness 60      # warm, cosy
python light.py white 6500                       # cool daylight
python light.py color purple --light bedroom     # RGB models only
python light.py color "#ff8800" -b 40
python light.py status
python light.py off --light all
```

`--light` matches the names from the app. Partial names work (`bed` matches "Bedroom Batten").
If you leave it out, the command applies to every light.

**White-only vs colour models:** White-tunable (CCT) battens only take `white` and `brightness`.
Colour commands work on the CCT+RGB models, such as the Garnet RGB.

## 4. Connect to Claude Desktop

Open Claude Desktop's config file:
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

(You can also get to it from Settings → Developer → Edit Config.)

Add this, using the **absolute paths** on your machine:

```json
{
  "mcpServers": {
    "glowbeat": {
      "command": "/ABSOLUTE/PATH/glowbeat/.venv/bin/python",
      "args": ["/ABSOLUTE/PATH/glowbeat/mcp_server.py"]
    }
  }
}
```

On Windows, the command is `C:\\path\\to\\glowbeat\\.venv\\Scripts\\python.exe`.

Restart Claude Desktop. Then you can ask things like:
- "Turn the bedroom light warm and dim to 30%"
- "Make all the lights purple"
- "Is the hall light on?"

### Claude Code (optional)

```bash
claude mcp add glowbeat -- /ABSOLUTE/PATH/.venv/bin/python /ABSOLUTE/PATH/mcp_server.py
```

## 5. Sync the lights to video and music (the main event)

<p align="center"><img src="docs/popup.png" alt="The Glowbeat popup: syncing a light during the Hymn For The Weekend show, with looks from Auto to Classical, brightness, colour and music sliders" width="290"></p>

The `extension/` folder is a Chrome/Edge extension. When a video plays in your browser, it samples the video's colours about 12 times a second. It sends a smoothed colour to `ambient_bridge.py`, which drives the lights. When the video pauses or stops, the lights go back to how they were.

```
video in browser -> extension (samples colours) -> ambient_bridge.py on 127.0.0.1 -> lights over Wi-Fi
```

Browser extensions can't talk to Tuya lights directly, which is why the bridge is needed.

**Start the bridge** (keep this terminal open while you watch):

```bash
python ambient_bridge.py                    # all lights
python ambient_bridge.py --light hall       # just one
python ambient_bridge.py --dry-run          # no lights: shows the colours in the terminal (good first test)
```

Useful options:
- `--max-hz 10`: how many updates per second the lights get (default 10). Measured on a Wipro Next batten: 10-15 a second works; above that the light starts dropping commands, and 60 is not reachable. Lower it if they lag or stutter.
- `--mode auto|rgb|cct`: `auto` detects white-only battens and maps the video to warm/cool white plus brightness.
- `--idle-timeout 4`: lights are restored if no colour arrives for this many seconds (for example, if the tab is closed).

**Install the extension:**
1. Open `chrome://extensions` (or `edge://extensions`) and switch on **Developer mode**.
2. Click **Load unpacked** and select the `extension` folder.
3. Pin it. The popup has an on/off switch, the bridge status, and sliders for brightness range, colour boost, smoothness and update rate.

**When Chrome isn't in front:** syncing carries on while Chrome is behind another app or minimised, as long as the video's tab is still the selected tab. Chrome stops drawing video frames while its window is hidden, so the picture freezes: until Chrome is back in front, the colours follow the music instead, stepping through bright colours on the beat. Switching to another tab stops it, and after a few seconds the light goes back to how it was.

**Song shows:** some videos have a hand-made light show that takes over when that exact video plays (switch it off with "Song shows" in the popup). The first is Coldplay's *Hymn For The Weekend* (youtube.com/watch?v=YykjpeuMNEk): a dim street glow, warm golds through the verses, Holi colours bursting on the beat in every chorus, a violet bridge, a moment of darkness and a white flash before the final drop, then a warm fade-out. The second is *BAALMAA* by OAFF and Divyam Sodhi (youtube.com/watch?v=Xs8ldPVTNYc), a fast ~132 BPM track: the light goes dark each time the bass cuts out, flashes white on each of the three drops, then jumps to a new neon or fire colour on every beat. No show strobes: colour changes are capped at one per beat. The popup shows the section playing. Shows live in `extension/experiences.js`: each is a list of sections (start time, look, colour palette, brightness range) and moments (bursts, blackouts), with times measured from the song's own sound. See *Make a song show* below to add your own.

**Brightness:** the light follows how bright the picture looks, on a curve made for LEDs, so dark scenes really go dark (a black frame turns the light's LEDs off when Min brightness is 0%, the default). Raise Min brightness if you'd rather keep a glow in dark scenes. Music strength and Beat punch still lift the level with the sound.

**Looks (presets):** the popup's Look buttons set colour boost, smoothness, music strength, beat punch and colour on beats in one go: Movie (calm, follows the picture), Chill, Pop, Party (strong colours, every beat flashes), Rock, Hip-hop and Classical. **Auto** picks one for you from words in the video's title ("lofi", "trailer", "remix", ...) or, failing that, from how the music sounds over about 10 seconds (how heavy the bass is, how often beats land, how much silence). It's a vibe guess, not real genre recognition, and it waits a few seconds before changing look so the light doesn't flip about. Moving any look slider switches to Custom.

**Fades and real white:** lights that support Tuya's live-control command (Wipro Next CCT+RGB battens do) glide between colours instead of jumping, while music beats still hit instantly. Pale or white scenes are mixed from the colour LEDs by default, which is softer and keeps the picture's tint. Start the bridge with `--white real` to use the light's own white LEDs instead (warm or cool to match the picture): brighter and cleaner, but can be glaring in a dark room. Other lights fall back to plain colour commands. `python demo_fade.py` shows the difference on your light (stop the bridge first).

**Music:** with **Pulse to the music** on (the default), the light's brightness also follows the sound: louder passages are brighter and drum hits make it pulse. The colour still comes from the picture. **Music strength** sets how much: 0% is picture only. This needs one click on the page first (a browser rule), and works only where the page lets the extension read the sound (YouTube does). Elsewhere the popup says "picture only" and the video's sound is left alone.

**Which sites work:**
- **Works:** YouTube, most news and social video, Vimeo, local video files, and most players that aren't DRM-protected.
- **Doesn't work:** Netflix, Prime Video, Hotstar and other DRM-protected services. The browser gives the extension black frames for these, and the popup will say so. This is a browser restriction, not a bug.
- Only the visible tab is synced. Small hover previews and thumbnails are ignored.

**Tips:**
- To make colours punchier or calmer, adjust **Colour boost** and **Smoothness** in the popup.
- Lights lag about 0.2-0.5 s behind the video. That's the Wi-Fi round trip to the light, and it's normal for Tuya lights.

## Troubleshooting

- **"unreachable" / timeouts:** Check that your computer is on the same Wi-Fi as the lights, and that the router isn't blocking device-to-device traffic (AP or client isolation). Running `python -m tinytuya scan` lists the lights it can see.
- **Error 914 / decrypt errors:** The local key is wrong, usually because the light was re-paired. Re-run the wizard.
- **IP changed:** Re-run `python -m tinytuya scan`, or reserve a fixed IP for each light in your router (DHCP reservation).
- **Mobile app:** Claude Desktop runs this server locally, so the light controls work from the Claude Desktop app on that computer, not from the phone app.

## Make a song show

1. Play the song in Chrome and note where it changes: intro, verses, choruses, drops,
   breakdowns, ending. (Watching the bass and loudness helps: the drops are where the deep
   bass jumps.)
2. Add an entry to `EXPERIENCES` in `extension/experiences.js`, keyed by the YouTube video id,
   with the video's `duration` in seconds (it's used to ignore ads), the song's `bpm`, a list of
   `sections` and optional `moments`. The Hymn For The Weekend show is a full example, and
   the comment at the top of the file explains each field.
3. Run `node extension/test_experiences.js` (it checks every show is well formed), reload the
   extension, and play the video. The popup shows which section is playing.

Pull requests with new shows are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Tests

```bash
.venv/bin/python -m unittest test_bridge       # bridge: light commands, white handling, restore
node extension/test_colour.js                   # colour picking and brightness curve
node extension/test_audio.js                    # beat detection, incl. a real recording
node extension/test_presets.js                  # looks and Auto
node extension/test_experiences.js              # song shows
```

## Privacy and security

- `devices.json`, `snapshot.json`, `tinytuya.json` and `tuya-raw.json` hold your lights' keys and
  your Tuya API secret. They are in `.gitignore`: never commit or share them.
- The bridge listens on `127.0.0.1` only and accepts requests only with the extension's header,
  so other computers and ordinary web pages can't drive your lights through it.
- The extension reads the video's picture and sound inside your browser and sends only a colour
  and a brightness to the bridge. Nothing is uploaded anywhere.

## Contributing

Light reports, song shows and fixes are all welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
Found a security problem? See [SECURITY.md](SECURITY.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

MIT: see [LICENSE](LICENSE).
