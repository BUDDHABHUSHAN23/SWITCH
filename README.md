# Switch

> Formerly "Mobile VS". Product name is being renamed to **Switch**; code identifiers (`mobileVs.*` settings, `Mobile VS: …` command palette entries, `MOBILE_VS/` folder) still use the old name and will be swept over in a separate pass.

Your other screen in your VS Code setup. Kick off a build in the terminal, walk away, get a buzz when it finishes with the exit code. Tap a quick-run button on your phone to fire `npm test` without touching the keyboard. Leave `npm run dev` running all day and let the phone be the surface for its errors, previews, and restarts.

Not SSH. Not a mobile IDE. Just glanceable pairing between the editor you're already using and the phone in your pocket.

## Layout

```
MOBILE_VS/
├── ARCHITECTURE.md   # full design + protocol + roadmap — read this first
├── docs/
│   └── protocol.md   # wire protocol reference (auto-derived from ARCHITECTURE §3)
├── extension/        # VS Code extension (TypeScript)
├── relay/            # WebSocket relay server (Node + ws)
└── app/              # Flutter mobile app (Dart)
```

## Quickstart (dev)

1. **Relay** — `cd relay && npm install && npm run dev` (listens on `ws://localhost:8787`).
2. **Extension** — `cd extension && npm install && npm run watch`, then F5 in VS Code to launch the extension dev host. Set `mobileVs.relayUrl` to `ws://localhost:8787`.
3. **App** — `cd app && flutter run` on a device on the same LAN. Point it at your dev machine's relay URL.
4. In VS Code, run **Mobile VS: Pair Phone**. Scan the QR (or type the code) on your phone.

## Versions

- **v1 (MVP)** — push notification when a terminal command finishes.
- **v2** — tap-to-run quick commands.
- **v2.5** — widgets, watch complications, iOS Live Activity / Dynamic Island.
- **v2.7** — "Wake me when…" conditions (buzz when tests pass, port opens, branch merged, file settles).
- **v2.8** — Dev Server Companion (open localhost on the phone, errors-only stream, live preview thumbnails, restart from phone).
- **v3** — interactive-prompt bridge (answer `[y/N]` from your pocket).
- **v4** — AI fix with one-tap apply + test-failure teleporter.
- **v5** — multi-workspace dashboard (+ opt-in live terminal).

See [ARCHITECTURE.md](./ARCHITECTURE.md) §8 for the full roadmap.
