# Switch — Architecture

> Formerly "Mobile VS". Product name is being renamed to **Switch**; code identifiers (config keys, command palette entries, folder / package names) still use the old names and will be swept in a separate change.
>
> Your phone as another screen in your VS Code setup. Not "SSH from a phone." The pitch is glanceability: kick off a build, walk away, get a buzz when it finishes; tap `npm test` from the couch without touching the keyboard. And when it matters — a stalled prompt, a failed test, a running build, a dev server that just started throwing errors — the desktop reaches into your pocket and your wrist.

---

## 1. Product principles

Three principles decide every scope call downstream.

1. **Glanceability beats power.** The phone is a *secondary* screen. If a feature only pays off when the user stops what they're doing and pokes at the phone for 30 seconds, it's the wrong feature. Buzz-when-done is right. Tap-to-run is right. A full IDE on the phone is wrong.
2. **The phone knows what the desktop knows.** No re-typing paths, no re-authenticating, no "which project is this again." Pair once, and the phone reflects the active workspace automatically.
3. **Zero surprises when the network dies.** The phone is on cellular in an elevator. Everything must degrade gracefully — reconnect, replay missed events, no ghost states.

A fourth principle emerged once the extraordinary features (§11) landed in scope:

4. **The desktop reaches out; it does not wait to be checked.** Widgets, complications, Live Activities, and prompt bridges all serve the same idea: the value comes from the phone *telling* you, not you *asking* the phone. If a feature requires opening the app to be useful, it is a fallback, not a headline.

---

## 2. System shape

```
┌───────────────────────┐            ┌──────────────────────┐            ┌────────────────────┐
│  VS Code Extension    │◄─── WSS ──►│    Relay Server      │◄─── WSS ──►│    Flutter App     │
│  (TypeScript)         │            │    (Node + ws)       │            │    (Dart)          │
│                       │            │                      │            │                    │
│  • Shell hook         │            │  • Pairing           │            │  • Pairing (QR)    │
│  • Script detection   │            │  • Session routing   │            │  • Command list    │
│  • Command runner     │            │  • Event fan-out     │            │  • Quick actions   │
│  • Prompt bridge      │            │  • Push dispatch     │            │  • Widget / watch  │
│  • Nav / edit apply   │            │  • AI fix relay      │            │  • Live Activity   │
└───────────────────────┘            └──────────┬───────────┘            └────────▲───────────┘
                                                │                                 │
                                                │  HTTPS                          │  APNs / FCM
                                                └────────────────►┌───────────────┴──────────┐
                                                                  │  Push provider (FCM)     │
                                                                  └──────────────────────────┘
```

Two live channels:

- **Teal (WSS, always on):** structured events — command start/end, terminal I/O, quick-run requests, prompt bridges. Bidirectional.
- **Amber (HTTPS + FCM push):** side-channel that fires when a command finishes, a prompt stalls, or a Live Activity needs to update *and the phone app is backgrounded*. This is the "extra screen" payoff — the phone doesn't have to be foreground to buzz you.

The relay exists for one reason: your dev machine has no public IP. Both the extension and the phone dial *out* to the relay, so we sidestep NAT/port-forwarding entirely.

---

## 3. Protocol

Frozen at v1 — every new capability adds new message types rather than mutating old ones. All messages are JSON, one per WebSocket frame.

### 3.1 Envelope

```jsonc
{
  "v": 1,               // protocol version
  "id": "01H...",       // ULID; correlates requests → responses
  "type": "cmd:start",  // see 3.2
  "ts": 1730000000000,  // ms epoch, sender clock
  "src": "ext" | "app" | "relay",
  "payload": { /* type-specific */ }
}
```

### 3.2 Message types — v1 / v2

| Type              | Direction     | Purpose                                                                 |
| ----------------- | ------------- | ----------------------------------------------------------------------- |
| `hello`           | ext↔app→relay | First frame after connect. Carries device token, workspace fingerprint. |
| `hello:ack`       | relay→*       | Confirms auth; carries paired peer status.                              |
| `pair:request`    | app→relay     | Phone submits 6-digit code from user.                                   |
| `pair:complete`   | relay→ext,app | Both sides get a persistent device token and each other's identity.     |
| `workspace:info`  | ext→app       | Current workspace name, root path, git branch, scripts list.            |
| `cmd:start`       | ext→app       | Terminal command began. Includes terminal id + command line.            |
| `cmd:end`         | ext→app       | Terminal command finished. Includes exit code + duration.               |
| `cmd:tail`        | ext→app       | Last N lines of output (only sent on failure by default).               |
| `cmd:run`         | app→ext       | Phone asked to run a script. Includes script id or raw command.         |
| `cmd:cancel`      | app→ext       | Kill the currently running command in a given terminal.                 |
| `push:notify`     | ext→relay     | Emit an FCM/APNs push (used when app is backgrounded).                  |
| `ping` / `pong`   | *             | Liveness. 30s interval.                                                 |
| `error`           | any→any       | Non-fatal problem report. `payload.code` + `payload.message`.           |

### 3.3 Message types — v2.5 and beyond

Additions that unlock the "extraordinary" features (§11). Each is opt-in on the extension side.

| Type                | Direction | Purpose                                                                                       | Slot   |
| ------------------- | --------- | --------------------------------------------------------------------------------------------- | ------ |
| `activity:update`   | ext→app   | Live Activity payload — running command, elapsed ms, progress hint. Also flows out as push.   | v2.5   |
| `widget:snapshot`   | ext→app   | Minimal state the home-screen widget renders: current status, last result, workspace name.    | v2.5   |
| `prompt:detected`   | ext→app   | The running command is stalled on stdin. Includes the prompt text and (if inferable) choices. | v3     |
| `prompt:response`   | app→ext   | User's chosen answer. Extension writes it to the pty stdin.                                   | v3     |
| `term:attach`       | app→ext   | Subscribe to live byte stream from a terminal (v3 feature — see §11.6).                       | v3/v5  |
| `term:data`         | ext↔app   | Raw terminal bytes (base64). Bidirectional once attached.                                     | v3/v5  |
| `term:detach`       | app→ext   | Stop live stream.                                                                             | v3/v5  |
| `ai:fix-request`    | app→relay | User asked the LLM to suggest a fix from a `cmd:tail`. Relay proxies to the model.            | v4     |
| `ai:fix-diff`       | relay→app | Model's suggested diff. Payload includes file path, base contents hash, unified diff.         | v4     |
| `edit:apply`        | app→ext   | Apply a suggested diff. Extension shows a preview in the editor and awaits confirmation.      | v4     |
| `edit:applied`      | ext→app   | Diff was applied (or user rejected). Includes commit-worthiness hint.                         | v4     |
| `nav:goto`          | app→ext   | Focus a file:line on the desktop. Uses `vscode.window.showTextDocument`.                      | v4     |
| `session:switch`    | app→relay | Rebind the app socket to a different paired workspace fingerprint.                            | v5     |
| `workspace:list`    | relay→app | All workspaces this device is paired with, plus online/offline state.                         | v5     |
| `condition:arm`     | app→ext   | Arm a "wake me when" condition. Payload names the kind + params + optional label.             | v2.7   |
| `condition:armed`   | ext→app   | Ack with a `conditionId` the phone uses to display/cancel it.                                 | v2.7   |
| `condition:fired`   | ext→app   | Condition became true. Payload includes matched context (exit code, file paths, sha, …).      | v2.7   |
| `condition:cancelled` | *↔*     | Either side dropped the condition (phone tapped cancel, extension tore down on workspace close). | v2.7 |
| `dev:server-detected` | ext→app | The running command bound a well-known dev server. Payload: framework, LAN URL, port.         | v2.8   |
| `dev:error`         | ext→app   | Classified error from the running dev server (build error, runtime error, HMR failure).       | v2.8   |
| `dev:preview`       | ext→app   | Compressed thumbnail of the browser preview + `capturedAt`. Optional feature.                 | v2.8   |
| `dev:restart`       | app→ext   | Request restart of the current dev server. `mode`: `"soft" \| "cache-clear" \| "kill"`.       | v2.8   |
| `dev:server-stopped` | ext→app  | The detected dev server exited or was killed. Closes any auto-opened tunnel.                  | v2.8   |

### 3.4 Ordering guarantee

Per-terminal ordering is preserved by the relay (single processing loop per session). Cross-terminal ordering is not — the phone stitches by `ts` on receive.

---

## 4. Pairing & auth

The most security-sensitive path. Kept boring on purpose.

1. User runs **Mobile VS: Pair Phone** in VS Code.
2. Extension generates a 6-digit numeric code + a random 128-bit nonce, and calls the relay: `POST /pair/init { code, nonce, workspaceFingerprint }`.
3. Relay stores `{ code → { nonce, extSocketId } }` with a **5-minute TTL**.
4. VS Code shows the code (and a QR containing `{ relayUrl, code }`).
5. Phone scans QR or types the code, sends `pair:request { code }` over WS.
6. Relay matches, issues both sides a `deviceToken` (opaque 256-bit random), and emits `pair:complete` on both connections carrying the *other* peer's short id.
7. Both sides persist their `deviceToken` and use it in the `hello` frame on all future connections.

Tokens are revocable from VS Code: **Mobile VS: Manage Devices** → tap a device → relay is told to invalidate that token. Phone will refuse to reconnect and prompt for re-pairing.

Threats considered:
- **Someone brute-forces the 6-digit code.** Relay rate-limits `pair:request` at 5/min per IP; codes are 5-min TTL and single-use. 10^6 space with 5-min windows ≈ vanishingly small hit rate.
- **Relay operator is adversarial.** Everything goes over WSS, but the operator sees plaintext bodies (necessary for routing). Live terminal output and AI fix diffs are the sensitive parts — we recommend self-hosting the relay for real work. The public relay is for personal use / demo only.
- **Command injection from phone.** Phone can only invoke commands from an explicit allowlist (see §6.2) — never raw shell strings.
- **AI fix drops in bad code.** All `edit:apply` messages surface a preview in VS Code and require explicit confirmation. Never auto-apply.

---

## 5. Sessions & routing

Each `deviceToken` maps to a **device**. Devices attach to a **session** identified by `workspaceFingerprint` (sha256 of workspace root path + git remote URL). One session = one desktop workspace + N paired phones. One phone can be paired to multiple workspaces (v5 multi-workspace).

Relay in-memory state:

```
sessions: Map<workspaceFingerprint, {
  ext: Socket | null,
  phones: Set<Socket>,
  lastEventCursor: number  // monotonic; used for replay-on-reconnect
}>

devices: Map<deviceToken, { kind: "ext" | "app", fingerprints: Set<string>, lastSeen }>
```

On reconnect, a client sends `hello { deviceToken, sinceCursor }`. Relay replays any buffered events past that cursor (bounded ring buffer of ~500 events per session). Beyond the buffer → client gets a `state:resync` and re-requests `workspace:info` fresh.

Nothing is persisted to disk on v1. The relay is stateless-on-restart on purpose — reduces attack surface, reduces ops. Pairings survive by virtue of the token living on the clients; the first `hello` after a relay restart re-registers.

---

## 6. Extension internals

### 6.1 Shell integration

Uses `vscode.window.onDidStartTerminalShellExecution` and `onDidEndTerminalShellExecution`. VS Code hands us `commandLine` and `exitCode` for free — no pty parsing, no shell prompt sniffing. Works with any shell that has shell integration enabled (default in modern VS Code).

For **prompt detection** (v3, §11.2) and **live terminal streaming** (deferred v5, §11.6), we don't hook the existing terminal — instead, we register a `TerminalProfileProvider` that spawns a `node-pty` process and duplicates bytes to a scanner + the relay. Users opt into this via a "Mobile VS Terminal" profile.

### 6.2 Command allowlist

Two sources, merged:

1. **Auto-detected**, refreshed on workspace open:
   - `package.json` → every entry in `scripts` becomes a runnable command.
   - `Makefile` → parsed for top-level targets.
   - `justfile` → parsed via `just --list --unsorted`.
2. **User-defined**, in `.vscode/mobile-vs.json`:
   ```jsonc
   {
     "commands": [
       { "id": "test-int", "label": "Integration tests", "run": "npm run test:integration" },
       { "id": "docker", "label": "Restart docker", "run": "docker compose restart" }
     ]
   }
   ```

The phone only sees `{ id, label }`. When it sends `cmd:run { id }`, the extension resolves the id to a run string locally — the phone never sees or sends raw shell.

### 6.3 Failure-tail buffer

The extension keeps a ring buffer of the last 40 lines of stdout per terminal. On `cmd:end` with a non-zero exit code, those lines are sent as a `cmd:tail` message, so the phone can show "your test failed with X" without needing to attach to the full stream. The same buffer feeds the AI fix flow (§11.3).

### 6.4 Nav & edit-apply bridge

When the phone sends `nav:goto { file, line }`, the extension calls `vscode.window.showTextDocument(uri, { selection: new Range(line, 0, line, 0) })`. `edit:apply` receives a unified diff, materializes it as a `WorkspaceEdit`, shows a diff preview via `vscode.commands.executeCommand("vscode.diff", ...)`, and only writes if the user confirms.

---

## 7. Flutter app internals

Screens:

- **Pair** — QR scanner (`mobile_scanner`) + manual code entry.
- **Home** — active workspace card (branch, dirty file count), a horizontal row of quick-command chips, and a scrolling list of recent commands with duration and exit code. Tapping a failed command reveals its `cmd:tail` and (v4) the "Ask AI to fix" button.
- **Prompt** — modal that pops when a `prompt:detected` arrives; shows the prompt text with Yes / No / Custom-input options; tap dispatches `prompt:response`.
- **Terminal** (v5) — `xterm.dart` widget fed by `term:data` frames, with an input row that sends keystrokes back.

Platform surfaces beyond the app itself:

- **iOS home-screen widget** (WidgetKit) — small/medium widget showing workspace name + last command status + tap-to-open.
- **Android home-screen widget** (Jetpack Glance) — same content, Material 3 styling.
- **Apple Watch complication** — corner + circular + rectangular complications rendered from the same widget snapshot.
- **Wear OS tile / complication** — parity with the Apple Watch offering.
- **iOS Live Activity** (ActivityKit + Dynamic Island) — running command with elapsed time and animated spinner; collapses into Dynamic Island when locked.
- **Siri Shortcut / Google Assistant action** — "Hey Siri, run tests on my dev machine" triggers `cmd:run` for a user-configured script.

State: `flutter_riverpod`. Persistent state (device token, last workspace snapshot, widget snapshot): `shared_preferences` (+ a platform-shared app group / ContentProvider for the widget). Push: `firebase_messaging`. WebSocket: `web_socket_channel`.

### 7.1 Background behavior

When the app is backgrounded:
- WS is kept alive via a foreground service on Android for ≤5 minutes after last activity, then dropped.
- After that, only push notifications wake the phone. Tapping the push resumes the WS.
- iOS: no background WS. Push is the only mechanism. The `cmd:end` and `prompt:detected` events arrive as FCM data-messages and are hydrated by the app's push handler; Live Activities update via `ActivityKit` in a Notification Service Extension.

---

## 8. Versioned roadmap

Each version is a shippable slice. The MVP is v1 alone — the rest are earned. Each version has a *pitch* — the one sentence you'd use to describe why someone should install it today.

### v1 — "Buzz when it's done" (MVP)

**Pitch:** kick off a build in VS Code, walk away, get a buzz when it's done with the exit code.

**Ship criteria:** you can pair once, run `npm run build`, put your phone in your pocket, and the notification arrives on your phone with the exit code before you forget you kicked it off.

- Extension: shell hook → `cmd:end` → relay → FCM push.
- Relay: pairing, session routing, FCM dispatch.
- App: pairing screen, home screen listing recent commands, push notifications.
- **Not in v1:** quick-run buttons, live terminal, output tail, widgets.

### v2 — "Tap to run"

**Pitch:** run `npm test` from the couch without touching the keyboard.

- Auto-detected commands from `package.json` scripts + Makefile + user overrides.
- Quick-command chips in the app.
- `cmd:run` round-trip.
- Failure-tail (`cmd:tail`) on non-zero exit.

### v2.5 — "It reaches out"

**Pitch:** you never have to open the app. Your build status is on your home screen and your wrist.

- iOS + Android home-screen widgets, both sizes.
- Apple Watch complications (three sizes) + Wear OS tile.
- iOS Live Activity + Dynamic Island for running commands.
- `activity:update` and `widget:snapshot` messages; extension emits both on cmd lifecycle.
- Siri Shortcut / Google Assistant intent — trigger `cmd:run` for a saved script by voice.

See §11.1 for design details.

### v2.7 — "Wake me when…"

**Pitch:** you name the condition; the desktop watches; your phone buzzes only when it flips true. Nothing to babysit, nothing to poll.

**Ship criteria:** from the phone, arm a condition like `tests pass on this branch`, `port 3000 opens`, `branch merged`, `no changes in src/ for 10m`; go do something else; buzz arrives the moment it holds.

- Condition catalog (v2.7 launch set):
  - `cmd:passes` — next run of a named command exits 0.
  - `cmd:fails` — next run of a named command exits non-zero (or times out).
  - `port:open` / `port:closed` — TCP probe on `localhost:<port>` transitions.
  - `file:settles` — a glob has had no writes for `N` seconds.
  - `git:branch-merged` — the paired workspace's current branch has landed on its upstream base.
  - `git:remote-ahead` — the tracked remote is `≥N` commits ahead (someone pushed).
- Protocol additions (§3.3): `condition:arm`, `condition:armed`, `condition:fired`, `condition:cancelled`.
- Evaluator lives in the extension (it has file system, git, port access — the relay never sees workspace paths). Each armed condition is a tiny scheduler tick (default 5 s, backoff for expensive probes).
- Fired conditions produce a normal `push:notify` — the phone-side UX reuses v1's push handling and adds an "armed conditions" tray.

**Not in v2.7:** cross-workspace conditions (`site A up AND site B up`), calendar-based conditions, LLM-composed conditions. All natural v3+ additions once the scheduler is in place.

See §9.7 for design details.

### v2.8 — "Dev Server Companion"

**Pitch:** the terminal you leave running all day — `npm run dev`, `vite`, `next dev` — has a phone-shaped surface. Open localhost on your phone in one tap, buzz on errors only, restart from the couch.

**Ship criteria:** with `npm run dev` running, the app shows a live dev-server card with: (a) an "Open on phone" button that hits the real URL on the LAN or through a tunnel, (b) an errors-only feed (HMR successes stay silent), (c) a Restart button. The card stays green while everything is fine and turns red the instant a build or runtime error lands.

- **Server detection.** Extension watches `cmd:tail` for well-known "listening" signatures per framework (Vite, Next, Nuxt, Astro, Remix, Rails, Django, Express, Rack). Emits `dev:server-detected { framework, url, port }`.
- **Errors-only classification.** New buffer variant that keeps only classified error lines: build errors, `Error:` / `TypeError:` runtime rows, framework-specific patterns, browser-side errors relayed via the (optional) dev-error bridge extension in the app's WebView. Everything else is discarded before it hits the wire.
- **Live preview.** Optional. Extension can screenshot the local browser preview (Puppeteer/CDP against an existing Chrome debug port, or a headless render of `http://localhost:<port>`) at a slow cadence (default 30 s + on-HMR) and push a compressed thumbnail via `dev:preview { pngBase64, capturedAt }`.
- **Restart.** Phone → `dev:restart { mode: "soft" | "cache-clear" | "kill" }`. Extension resolves to a workspace-defined command (`.vscode/mobile-vs.json` `dev.restart` / `dev.restart:cache-clear`), or falls back to signaling the child pty.
- **Protocol additions (§3.3):** `dev:server-detected`, `dev:error`, `dev:preview`, `dev:restart`.
- **Tunnel.** For phones off the LAN, extension can auto-open a Cloudflare / tailscale / ngrok tunnel on request; URL is scoped to the workspace and closed on `dev:server-stopped`. No tunnel by default — LAN URL first, tunnel is a per-workspace toggle.

**Non-goals for v2.8:** editing anything (that's v4). Streaming raw dev-server logs (v5 opt-in). "Deploy from phone" (never).

See §9.8 for design details.

### v3 — "Walk away from anything"

**Pitch:** even scripts that ask questions can be answered from your pocket. No script is uninterruptible.

- Mobile VS Terminal profile (node-pty wrapper) — opt-in.
- Prompt detector — regex + shell heuristics (`[y/N]?`, `Password:`, `Continue? `, `Overwrite?`).
- `prompt:detected` push → phone modal with tappable answers → `prompt:response` writes to stdin.
- Handles the "npm audit fix requires confirmation" and "git rebase --continue" class of stalls.

See §11.2 for design details.

### v4 — "The debug loop collapses"

**Pitch:** a build failed while you were walking the dog; by the time you sit back down, the fix is already staged.

- AI fix request: phone sends `cmd:tail` + relevant file context to an LLM (via relay, using the user's own key).
- Model returns a unified diff (`ai:fix-diff`).
- Phone shows the diff inline; tap Accept → `edit:apply` → extension shows a VS Code diff preview → user hits ✓.
- Stack-trace / test-failure parser: extension turns `file:line` mentions in `cmd:tail` into tappable rows.
- Tap a row → `nav:goto` → your desktop cursor lands on the failing line.

See §11.3 and §11.4 for design details.

### v5 — "Personal ops dashboard"

**Pitch:** every machine you dev on — laptop, tower, cloud box — in one card. One glance sees them all.

- One extension install per machine, one phone paired to N of them.
- App root screen: a card per workspace (idle / running / last result).
- `session:switch` for the app to rebind between workspaces without re-pairing.
- (Optional) Full live terminal streaming via `term:*` messages — no longer the headline, just there if you want it. Design in §11.6.

### Cut / demoted

- **Full live terminal mirroring** was the old v3 headline. Demoted to an optional v5 feature. The prompt bridge (§11.2) delivers 90% of the "interact with running commands from your phone" value at 10% of the engineering cost. Anyone still wanting bytes-on-a-tiny-screen can opt into it in v5.

---

## 9. Extraordinary features — deep dives

Each of these is what elevates Mobile VS from "nice utility" to "wait, it does *that*?". They share a DNA: they exploit the fact that the desktop knows exactly what's happening in your workspace and can reach into your pocket, wrist, or lock screen at the right moment.

### 9.1 Widgets, complications, Live Activities

**What it looks like.** You unlock your phone. Without opening any app, the widget on your lock screen says `deye-battery-platform · build: passing · 2m ago`. You raise your wrist mid-build; the watch face shows a green dot. When a command starts running, an iOS Live Activity appears with the command name and an animated spinner; if you lock the phone, it collapses into the Dynamic Island. When the command ends, the Live Activity flips to its final state (green tick or red cross) and self-dismisses.

**Why it's extraordinary.** This is the *canonical* delivery of the "second screen" promise. Every other feature requires you to notice a notification or open the app. Widgets are ambient — the information is just *there* whenever your eyes land on the phone. Nobody has this for *local* dev.

**How it works.**
- Extension emits `widget:snapshot` on every cmd lifecycle event: `{ workspaceName, status: "idle"|"running"|"passing"|"failing", lastCommand, lastResult, updatedAt }`.
- App writes that snapshot to a platform-shared store (iOS App Group / Android shared preferences via a ContentProvider).
- WidgetKit / Glance widget reads the snapshot and re-renders on a timer + explicit refresh (via `WidgetCenter.shared.reloadAllTimelines()` triggered from the FCM handler).
- Apple Watch: the same snapshot syncs to the watch via `WatchConnectivity`, complications render from it.
- Live Activity: `activity:update` messages are pushed to the phone as APNs data messages; the app's Notification Service Extension calls `Activity.update(ActivityContent(...))`.

**Why it's cheap to build.** No new backend. No new protocol beyond `widget:snapshot` and `activity:update`. All the mechanism is per-platform native code that reads a shared blob.

### 9.2 Interactive-prompt bridge

**What it looks like.** You kick off `npm audit fix` and go make coffee. It hits `Do you want to continue? [y/N]` and would normally stall forever. Instead, your phone buzzes: a modal shows the prompt text with big **Yes** and **No** buttons (and a **Custom** row for anything freeform). You tap Yes. The script continues. You never went back to the desk.

**Why it's extraordinary.** It closes the one hole in the "walk away from your build" pitch. Right now, any script that might ask a question is uninterruptible — you have to sit and watch. With the prompt bridge, *no script is uninterruptible*. That reframes the whole product from "notifier" to "remote operator."

**How it works.**
- User opts into the **Mobile VS Terminal** profile (a `TerminalProfileProvider` in the extension) for scripts they want bridged. Or the extension can offer to relaunch the last failed command through it.
- The extension spawns the shell via `node-pty` and scans stdout for prompt patterns: `? [y/N]`, `? [Y/n]`, `[y/n]?`, `Password:`, `? ` at end of line with no newline for >2s, plus a user-extendable list.
- On match, extension emits `prompt:detected { terminalId, prompt, suggestions: ["y", "n"] }` and stops emitting tail lines until responded.
- Phone shows a modal (foreground) or high-priority push (background). Tapping an option sends `prompt:response { terminalId, answer }`.
- Extension writes `answer + "\n"` to the pty stdin.

**Failure mode.** If the phone doesn't respond within a configurable timeout (default 5 min), the extension writes the "safe" default (whatever the prompt indicates as capital-letter default, e.g. `N` for `[y/N]`) or kills the process. Behavior chosen per-script in `mobile-vs.json`.

### 9.3 AI fix with one-tap apply

**What it looks like.** Your integration tests fail. You get the usual push. You tap through to the command; there's a new button: **Ask AI for a fix**. Ten seconds later, the phone shows a unified diff — three-line change to `services/orderProcessor.ts` — with syntax colouring and a plain-English summary above it. You tap Accept. On your desktop, VS Code opens a diff view; you glance, hit ✓, and the change lands. Total time from failure notification to fix in the editor: under a minute, without ever sitting down.

**Why it's extraordinary.** Every dev tool with an AI assistant expects you to *ask* it something in the IDE. Mobile VS flips it: the AI proactively shows up where the failure was noticed (your phone), and the *apply* happens back in the IDE with full preview. It collapses the four-step debug loop — read error, switch context, try fix, rerun — into two taps.

**How it works.**
- Phone sends `ai:fix-request { commandTail, workspaceFingerprint, filePaths }` to the relay.
- Relay proxies to the user's chosen LLM (their own API key stored per-device on the phone).
- Extension pre-emptively sends a "context bundle" — file contents mentioned in the tail — to the relay when a failure happens, so the AI has code to reason about.
- Model returns a structured response: `{ summary, changes: [{ file, unifiedDiff }] }`.
- Phone renders it; user taps Accept; `edit:apply` flows to extension.
- Extension materializes the `WorkspaceEdit`, opens a diff preview, and waits for the user's explicit ✓ before saving. Never auto-applies.

**Guardrails.** The model never gets `.env`, secrets, or anything outside the workspace root. The user configures allowed file globs. Every fix is diff-previewed before write.

### 9.4 Test-failure teleporter

**What it looks like.** A test suite fails. Your phone shows the usual failure-tail, but with tappable `Order.test.ts:47` and `Order.test.ts:81` rows extracted from the output. You tap one; your VS Code cursor jumps to that exact line, ready for you to look when you're back at the desk. If you tap two rows, both are opened in the editor's tab strip.

**Why it's extraordinary.** It turns the phone into a *spatial navigator* for your desktop codebase — the opposite of how anyone thinks about phones. You can triage a failure on the walk back to your desk and by the time you sit down, the right files are already open at the right lines.

**How it works.**
- Extension parses `cmd:tail` for `file:line` patterns matching known test-runner outputs (Jest / Vitest / pytest / go test / RSpec). Each match is included in the `cmd:tail` payload as a structured `hits: [{ file, line, snippet }]` field.
- Phone renders each hit as a tappable row inside the failure-tail card.
- Tapping sends `nav:goto { file, line }` → extension calls `vscode.window.showTextDocument`.

### 9.5 Multi-workspace dashboard

**What it looks like.** You have three paired workspaces: your laptop's `web`, your tower's `data-pipeline`, and a cloud dev box's `infra`. The app's root screen is a stack of three cards. `web` is idle. `data-pipeline` is running (30-min test suite, spinner spinning). `infra` shows a red cross from a failure 5m ago. You tap `data-pipeline` → the whole app switches to its context; you can see its scripts, its recent commands, its tail.

**Why it's extraordinary.** For anyone with more than one dev environment (which is most people once they have a work machine plus a personal machine), this is a personal mini-CI dashboard. Nobody offers this because nobody thinks about dev environments as things that can be observed from *outside*.

**How it works.**
- Each extension install creates its own `workspaceFingerprint` at pairing time. A single phone's `deviceToken` can be associated with multiple fingerprints.
- Relay tracks `devices: Map<token, { fingerprints: Set }>`; on `hello`, relay sends `workspace:list` to the phone with online/offline flags for each paired workspace.
- `session:switch { fingerprint }` rebinds the app's routing target; the relay stops forwarding events from the old workspace and starts forwarding from the new one.
- Widget + watch can be configured to show one workspace or an aggregate ("2/3 idle, 1 running").

### 9.6 Live terminal (demoted)

**What it looks like.** Same as any SSH-on-phone experience. Not the point of this product.

**Why it's demoted.** It costs a lot to build (a real terminal emulator on both sides, bidirectional byte pumping, resize handling, ANSI parsing) and only shines in a narrow case: I want to *type into* a running command from my phone. The prompt bridge (§9.2) handles the common variant of that (answer y/N prompts). Everything else — kicking off commands, seeing what's running, getting failure tails, applying fixes — is served better by higher-level flows.

**Kept as an opt-in v5 feature** for the rare "SSH-on-my-phone" case. Implementation: `node-pty` on the extension side, `xterm.dart` on the app side, `term:attach`/`term:data`/`term:detach` protocol messages.

### 9.7 "Wake me when…" conditions

**What it looks like.** You just pushed a branch and want to know the second it's merged. From the phone's condition tray you tap **New** → **Branch merged** → the current branch is pre-filled → **Arm**. You put the phone away. Forty minutes later, buzz: `feat/orders merged into main · 3 commits · 4m ago`. You never opened GitHub, you never polled `git fetch`. Or you kick off a flaky test suite and arm `next run of npm test passes`; two runs later, the phone buzzes with the passing exit and a duration.

**Why it's extraordinary.** It generalises v1's "buzz when this command ends" into "buzz when the world matches this shape." Every dev has a dozen little "I'll check that in a bit" states — a port that isn't up yet, a branch that isn't merged, a stubborn file that keeps getting rewritten by a linter. Each one costs a mental thread. Conditions turn every one of them into fire-and-forget.

**How it works.**

- **Phone arms a condition.** `condition:arm { kind, params, label? }`. Extension responds with `condition:armed { conditionId }`. The phone's condition tray shows it with a tappable Cancel.
- **Extension is the evaluator.** Each armed condition holds a small evaluator record in an in-memory map keyed by `conditionId`. Types shipped in v2.7 launch:
  - `cmd:passes` / `cmd:fails` — subscribes to the extension's own `cmd:end` bus; matches on `scriptId` or a normalised command string; fires on the first matching outcome.
  - `port:open` / `port:closed` — 5 s TCP connect probe with jitter; fires on state transition (never on the first observation, so an already-open port doesn't false-fire).
  - `file:settles` — `vscode.workspace.createFileSystemWatcher(glob)`; fires when there has been no `onDidChange` / `onDidCreate` in the window for `stableForMs`.
  - `git:branch-merged` — runs `git for-each-ref refs/remotes/<upstream>` and `git merge-base --is-ancestor <branchTip> <upstreamHead>` on a 60 s cadence; also nudged by workspace focus.
  - `git:remote-ahead` — `git ls-remote` cadence + `rev-list --count` against the local tracking ref.
- **Cadence and cost.** Each condition declares a `cheapCadenceMs` (default 5 s) and an `expensiveCadenceMs` (default 60 s). Network / process-launching conditions use the expensive cadence with exponential backoff on error. All evaluators are gated on the workspace window being focused *or* the condition being armed within the last 24 h (older conditions decay to the expensive cadence only).
- **Firing.** When a condition matches, extension emits `condition:fired { conditionId, matchedContext }`. `matchedContext` carries just enough to describe the result on the notification (exit code + duration for `cmd:passes`, sha + parent count for `git:branch-merged`, etc.). It also generates a normal `push:notify` so the buzz arrives when the app is backgrounded.
- **Cancellation & lifecycle.** `condition:cancelled` may originate from either side. On workspace close the extension cancels all conditions it owns and tells the phone. Conditions are not persisted across extension restarts in v2.7 — the phone re-arms surviving conditions from its own tray on reconnect (idempotent by `conditionId` on the phone side; extension issues a new one).
- **Ordering guarantee.** Same as any per-terminal event — a `condition:fired` for a `cmd:passes` condition is emitted *after* the corresponding `cmd:end`, so the phone can show the exit code / duration in the fire notification.

**Failure modes.** If the extension goes offline before a condition fires, the phone marks it "watching desktop offline" and stops counting armed time — no false negatives are inferred. If the phone is offline, `condition:fired` sits in the relay's per-session ring buffer (§5) until replay; if the buffer wraps, the phone gets `state:resync` and the extension re-fires any *still-true* conditions on request.

**Guardrails.** The condition catalog is a closed set on the extension side (no shell strings from the phone). File globs and port numbers are validated (globs anchored to the workspace root, ports 1–65535). One workspace can hold up to 20 armed conditions; older cancel out to keep the evaluator hot loop small.

### 9.8 Dev Server Companion

**What it looks like.** You start `npm run dev`. The running card in the app changes shape: the framework icon appears (Vite, Next, whatever), the workspace URL becomes a big tappable "**Open on this phone**" button, and the tail is replaced by a green **Errors: 0** row. Halfway through a refactor you save a broken file; the phone buzzes with `Vite · TypeError in Cart.tsx:47` and the row goes red. You tap it → the desktop cursor lands on the line (via §9.4's teleporter). Later, HMR gets wedged; from the couch you tap **Restart · cache clear**, and the desktop cycles the server. Optional: a live thumbnail of the running page updates every 30 s so you can see your CSS change without alt-tabbing.

**Why it's extraordinary.** Every other Switch feature assumes the terminal command *ends*. `npm run dev` never ends — it's the developer's whole day. Without this, the app has nothing to say during that day. With it, the phone becomes the ambient dev-server dashboard: preview, errors, restart, open-on-phone — the four things you actually do with a running dev server, delivered where the desktop can't reach.

**How it works.**

- **Detection.** Extension watches `cmd:tail` lines through a small per-framework matcher registry: Vite (`Local:   http://…`), Next (`- Local:        http://…`), Nuxt, Astro, Remix, Rails (`Listening on tcp://…`), Django (`Starting development server at http://…`), Express variants (`listening on port N`), etc. First match emits `dev:server-detected { framework, url, port }` and swaps the phone card into dev-server mode. Loss of the child process (`cmd:end` for the parent terminal) emits `dev:server-stopped`.
- **Errors-only classification.** A new `DevErrorClassifier` sits alongside the tail buffer. Instead of shipping every line, it emits `dev:error { severity, source, message, hits?: [{file, line}] }` for lines matching:
  - build errors from the detected framework (Vite's overlay payload, Next's build error format, TypeScript compiler lines);
  - unhandled runtime errors from Node stdout / stderr (`Error:`, `UnhandledPromiseRejection`, framework-specific patterns);
  - browser-side errors, via an optional in-page bridge (a `<script>` tag Switch injects if the user opts in — captures `window.onerror` and unhandled rejections, posts them back to a small HTTP endpoint the extension exposes on `localhost`). Opt-in per-workspace; off by default because it modifies served pages.
  Everything else is dropped before it hits the wire. HMR successes are silent by design.
- **Live preview.** Two modes, both optional:
  - **CDP mode** — if the user is running Chrome/Edge with `--remote-debugging-port`, extension attaches, screenshots the active tab whose URL matches the dev-server origin, downsamples to ≤120 KB PNG, pushes `dev:preview { pngBase64, capturedAt, sourceUrl }`.
  - **Headless mode** — spawn `puppeteer-core` against a bundled or user-provided Chromium, render the dev-server URL at 375×667, screenshot on the same cadence. Higher cost, works without a live browser.
  Cadence: default 30 s + on `dev:error { severity: "cleared" }` (build recovered) + on the app requesting a fresh capture. The screenshotter is completely off unless the user turns it on for this workspace.
- **Open on phone.** Phone taps **Open on this phone** → sends `dev:open-preview` (a small subtype of `dev:restart` — same message family). Extension resolves:
  1. If the phone is on the same LAN as the dev machine (workspace fingerprint is joined by an active WS from an IP in the same private block), respond with the LAN URL (`http://<lan-ip>:<port>`). No tunnel spun up.
  2. Otherwise, if `switch.tunnel.provider` is set for the workspace (`cloudflared`, `tailscale-funnel`, `ngrok`), extension opens an ephemeral tunnel scoped to this port, waits for the URL, responds with it. Tunnel is closed on `dev:server-stopped` or after `switch.tunnel.maxAgeMinutes` (default 30). Never on by default.
  3. If neither is available, the phone shows a small explainer with a copy-URL button for the LAN URL and a "set up a tunnel" link.
- **Restart.** Phone → `dev:restart { mode }`. Extension resolution order:
  1. Workspace override in `.vscode/mobile-vs.json` (`dev.restart`, `dev.restart:cache-clear`, `dev.kill`).
  2. Known-framework default (Vite: send `rs\n` to pty; Next: kill child and re-run the same command; etc.).
  3. Fall back to killing the child pty and re-running the last command line.
- **State fan-out to widgets.** The v2.5 `widget:snapshot` gains dev-server fields (`{ devServer?: { framework, status: "idle"|"running"|"error", errorCount, lastErrorAt } }`) so the home-screen widget and Live Activity reflect dev-server health without needing new payloads.

**Failure modes.** If the framework matcher misses (custom starter, unusual output), the card stays in generic `cmd:running` mode — the feature degrades to the v1/v2 experience, never worse. Restart resolution failures surface as a small toast on the phone with the extension's error message; the running command is left untouched. Preview screenshotting failure disables that surface for the rest of the session (no repeated attempts) and pushes a single `dev:error { source: "preview" }` so the phone can hide the thumbnail area.

**Guardrails.** No dev-server code goes over the relay unless a `dev:error` classifies it. No screenshot leaves the machine unless the workspace opted into preview. Tunnel URLs are workspace-scoped and torn down aggressively. The in-page browser-error bridge is off by default because it means the served HTML is modified.

---

## 10. Non-goals

Listed explicitly so scope creep dies fast:

- **Not** a mobile IDE. No code editing on the phone. Ever. AI-suggested edits happen on the *desktop* via diff-preview, initiated from the phone.
- **Not** SSH. If you want a shell on your phone, use Termius. Switch is bound to your desktop's context; live terminal is a v5 opt-in, not the pitch.
- **Not** a team tool. One dev, N of their own phones and machines. No sharing, no auth beyond device tokens.
- **Not** persistent history. What runs, runs. If you want durable logs, use a real logging system.
- **Not** a CI dashboard. Multi-workspace (§9.5) shows *your local dev machines*, not GitHub Actions or Jenkins. Deliberate — those already have good dashboards; local dev doesn't.

---

## 11. Open questions

- Should the phone be able to *type* into a running command (stdin) beyond prompts, or only start / kill / answer prompts? (Leaning: prompt bridge in v3 handles the 90%; full stdin belongs to the v5 live terminal opt-in.)
- Quick commands: fuzzy-search in a giant list, or keep it to a chip row of the top N? (Chip row for glanceability; long-press → full list.)
- Push provider: FCM only, or add OneSignal for easier self-hosting? (Ship FCM first; OneSignal iff self-hosters ask.)
- AI provider: user's own key vs a hosted proxy? (User's key. Anything hosted is a data-egress concern for source code.)
- Live Activity fidelity on Android: no direct equivalent. Do we approximate with a persistent notification, or ship the feature iOS-only in v2.5 and revisit? (Persistent notification with rich content is fine; ship both.)
