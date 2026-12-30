# Testing Deadzone graphics locally

Run from the project root with Node dependencies installed. Keep ports private.

```sh
node --test test/easer.test.js
DATA_FILE="$(mktemp -d)/world.json" PORT=18080 npm start
```

Wait until the world reports up at `curl -fsS 127.0.0.1:18080/health`.
Use a fresh browser profile and a separate temporary Godot home. The native client defaults to a remote host, so keep the host override on every run. Use a copy of the project for import if you want to avoid generated metadata in your checkout.

```sh
sandbox=$(mktemp -d)
cp -R godot "$sandbox/game"
export DEADZONE_HOST=ws://127.0.0.1:18080
HOME="$sandbox" godot --headless --path "$sandbox/game" --import
HOME="$sandbox" godot --path "$sandbox/game"
```

Play twice with the same temporary home to check lobby registration and returning play. Use a different callsign in the browser. Verify players can see each other. Stop the hub with Ctrl+C when finished.

## Device comparison

Use the same route from a town street through forest to the river, same camera and weather, and one minute per run after loading. Compare the same device and preset with and without browser adaptation (`/?noease`, reapply after joining if the URL changes). Enable Frame rate on screen. On desktop, hover for p95 frame time. Record screen and world resolution, median and p95 frame time, memory and visible stalls. For native runs use the Godot profiler. Test a phone, integrated graphics and a desktop GPU separately.

- Browser resolution steps use 100%, 88%, 76% and 65% of the budgeted width and height, with a floor of 0.6 pixels per CSS pixel. Post effects ease first. Picking a preset resets adaptation.
- Godot targets 30 fps on mobile and 60 elsewhere. It ignores eight seconds after entry or focus changes. Two slow three-second windows lower resolution one step. Four smooth windows restore one. Verify UI stays sharp and aim, cover and collision stay aligned.
- In rain, check streaks wrap without stretching, road paint remains readable, terrain darkens gradually and water becomes choppier. Check the transition back to dry weather.

Software rendering and synthetic frame times cannot establish hardware frame rates. The native source changes require rebuilding the client. Existing packaged downloads do not include them.

## Mobile regression checks

After importing the temporary Godot copy, run `HOME="$sandbox" godot --headless --path "$sandbox/game" --script res://tests/touch.gd`. This exercises simultaneous movement, looking, a third touch and focus loss without joining a world.

In browser Settings, Adaptive graphics defaults to 30 on phones and other low-power devices and 60 elsewhere. The target guides quality changes without limiting frame rate. Select Off for a fixed preset comparison. Reload to check persistence. Switch applications during a slowdown and check that the earlier samples don't trigger an immediate downgrade on resume.
