# Contributing to Glowbeat

Thanks for helping! Glowbeat is a small hobby project, so small, focused changes are easiest to review.

## The most useful contributions

1. **Light reports.** Tried Glowbeat on a light that isn't a Wipro Next batten? Open a
   [light compatibility report](https://github.com/shubham0008/glowbeat/issues/new?template=light_report.yml),
   whether it worked or not.
2. **Song shows.** A show is a short list of timed sections in `extension/experiences.js`.
   See [Make a song show](README.md#make-a-song-show).
3. **Bug fixes** with a test that fails before the fix.

For bigger changes (new light types, another browser), open an issue first so we can agree on the approach.

## Development setup

```bash
git clone https://github.com/shubham0008/glowbeat.git && cd glowbeat
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
```

Load `extension/` as an unpacked extension at `chrome://extensions` (Developer mode on),
and reload it there after each change.

## Tests

All tests run offline, without a light:

```bash
python -m unittest -v test_bridge
for t in extension/test_*.js; do node "$t"; done
```

GitHub Actions runs the same tests on every pull request.

## Ground rules

- **Never commit keys.** `devices.json`, `snapshot.json`, `tinytuya.json` and `tuya-raw.json`
  hold your lights' local keys and your Tuya API secret. They are in `.gitignore`; keep it that way,
  and don't paste them into issues.
- **Local only.** Glowbeat must keep working without any cloud service while it runs.
- **No strobing.** Shows change colour at most once per beat. Rapid flashing can trigger seizures
  in people with photosensitive epilepsy.
- **Plain style.** Vanilla JavaScript with no build step and no dependencies; Python standard
  library plus tinytuya.
- Brand names only describe which lights work: don't use logos or suggest any endorsement.

By contributing you agree that your work is released under the [MIT License](LICENSE).
