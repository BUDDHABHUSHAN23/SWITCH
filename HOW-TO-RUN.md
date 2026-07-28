# How to see Switch working

> Product name: **Switch** (formerly Mobile VS). The command palette entries and settings below still say "Mobile VS" because the code hasn't been swept yet — this is intentional, so following the steps below still works on the current codebase.

Three tracks, in order of setup effort. Do them in this order the first time.

---

## Track 1 — See the extension emit events (2 minutes)

Fastest smoke test. You don't need the phone, the relay, or anything else — just verify the extension is alive and logging.

1. Open [MOBILE_VS](.) in VS Code.
2. Press **F5**. A second VS Code window opens (the "Extension Development Host") with the extension loaded. The task bar in your original window will show `extension:watch` building.
3. In the dev-host window: **View → Output**, then pick **Mobile VS** in the dropdown on the right.
4. Open any folder in the dev-host window, then run something in its terminal: `dir`, `node --version`, whatever.
5. You should see lines like `[start] pwsh: dir` and `[end] pwsh: exit=0` in the Mobile VS output channel.

If those log lines appear, the extension is running and the shell hook is firing. No relay yet — the "no device token yet" warning is expected until you pair.

---

## Track 2 — See the whole pipeline in a browser (10 minutes)

Uses the browser-based **phone simulator** so you don't need Flutter or a real phone. Everything runs on your machine.

**Terminal A — relay:**
```bash
cd relay
npm install       # once
npm run dev       # keeps running; listens on :8787
```

You should see `[relay] listening on :8787`.

**In your normal VS Code window** — start the extension dev host with **F5** (see Track 1). In the dev-host window:
1. **Ctrl+,** → search "mobile vs" → set **Mobile VS: Relay Url** to `ws://localhost:8787`.
2. Open a folder (any folder — but a Node project with `package.json` scripts is more fun).
3. Command palette (**Ctrl+Shift+P**) → **Mobile VS: Pair Phone**.
4. A notification pops with a 6-digit code. Copy it.

**Browser — the phone simulator:**
1. Open `http://localhost:8787/sim` in a browser tab.
2. Leave the relay URL as `ws://localhost:8787`, type the 6-digit code, click **Pair**.
3. The pair card disappears; you should see the workspace name + ambient status card + quick-run chips (one per `package.json` script).

**Now try things** — each of these should show up on both sides in real time:

| Do this in VS Code | See on the sim |
| --- | --- |
| Run `dir` in a terminal | New row in Recent; ambient card flips to green ✓ |
| Run `exit 1` (fails on purpose) | Row shows ✕ with exit 1; ambient flips to red |
| Run a long command (`ping -n 5 localhost` on Windows, `sleep 5` on mac/linux) | Running banner appears at top with elapsed seconds; ambient goes blue "RUNNING" |
| Tap a quick-run chip on the sim | The command runs in your VS Code terminal |
| Run `npm audit fix` in a Node project (has interactive prompt) | Prompt sheet pops on the sim with tappable Yes/No; tap → answer flows to the terminal |

The **Log** button (bottom right of the browser) shows every WS frame in/out — useful for debugging.

---

## Track 3 — The actual Flutter app (30+ minutes, needs Flutter installed)

Flutter isn't installed on this machine. Once you install it, run:

```bash
cd app
flutter create .            # materializes ios/ + android/ folders (only needed once)
flutter pub get
flutter run                 # picks up any connected device or running emulator
```

Same pairing flow as the browser sim: enter relay URL (`ws://10.0.2.2:8787` on Android emulator; `ws://<your-mac-ip>:8787` on a physical device), then the 6-digit code from VS Code.

Native home-screen widgets, Apple Watch complications, and Live Activities are the v2.5 features that need per-platform native code (WidgetKit / Jetpack Glance). Not built yet — the payload plumbing is in place, but the widget/complication targets need to be added after `flutter create .`.

---

## Troubleshooting

- **Sim says "connecting…" but never connects** — check the relay terminal for errors. Make sure `mobileVs.relayUrl` in the dev-host settings actually points at `ws://localhost:8787`.
- **Pair returns 400 "invalid code"** — codes expire after 5 minutes and are single-use. Just run **Mobile VS: Pair Phone** again.
- **Extension never emits `cmd:start`** — VS Code shell integration must be on. Check `terminal.integrated.shellIntegration.enabled` is true (the default). Zsh / bash / pwsh / fish support it out of the box.
- **Prompt bridge doesn't fire on `npm audit fix`** — depends on the exact prompt string. Watch the Mobile VS output channel; if the tail buffer captured the prompt line but no `[prompt]` line showed up, the regex in [extension/src/promptDetector.ts](extension/src/promptDetector.ts) didn't match — send me the tail and I'll add the pattern.
- **`Cannot find module` when running relay** — you're outside `relay/` when running `npm run dev`. `cd relay` first.
