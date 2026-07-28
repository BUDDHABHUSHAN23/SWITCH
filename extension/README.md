# Switch — VS Code Extension

The desktop half of Switch. Hooks terminal execution events, exposes the workspace's runnable commands to your phone, and pushes notifications when commands finish.

> Renamed from Mobile VS. Both `switch.*` and `mobileVs.*` config keys are accepted (new wins); both `switch.pairDevice` and `mobileVs.pairDevice` command ids are registered so existing keybindings keep working; device tokens migrate silently on first activation. Legacy keys are marked deprecated in the Settings UI.

## Development

```bash
npm install
npm run watch    # in one terminal
# Press F5 in VS Code to launch the extension dev host
```

Point `switch.relayUrl` at your local relay (`ws://localhost:8787` in dev) and run **Switch: Pair Phone** from the command palette.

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
