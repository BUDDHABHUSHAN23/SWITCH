# Switch — VS Code Extension

> Product name: **Switch** (formerly Mobile VS). The `mobileVs.*` settings and `Mobile VS: …` command palette entries below still reflect the code as it stands; renames land with the code sweep.

The desktop half of Switch. Hooks terminal execution events, exposes the workspace's runnable commands to your phone, and pushes notifications when commands finish.

## Development

```bash
npm install
npm run watch    # in one terminal
# Press F5 in VS Code to launch the extension dev host
```

Point `mobileVs.relayUrl` at your local relay (`ws://localhost:8787` in dev) and run **Mobile VS: Pair Phone** from the command palette.

## Files

- [src/extension.ts](src/extension.ts) — activation, shell-execution hooks, relay message handling.
- [src/protocol.ts](src/protocol.ts) — wire types shared with the relay and app.
- [src/relayClient.ts](src/relayClient.ts) — reconnecting WebSocket client.
- [src/pairing.ts](src/pairing.ts) — 6-digit code flow via relay HTTP endpoints.
- [src/scriptDetector.ts](src/scriptDetector.ts) — reads `package.json` scripts, Makefile targets, and `.vscode/mobile-vs.json`.
- [src/workspace.ts](src/workspace.ts) — assembles workspace snapshot + git state for the phone.
- [src/tailBuffer.ts](src/tailBuffer.ts) — ANSI-stripped ring buffer for failure-tail payloads.
- [src/deviceStore.ts](src/deviceStore.ts) — device token in `SecretStorage`, paired-device list in `globalState`.

See [../ARCHITECTURE.md](../ARCHITECTURE.md) for the full design.
