# Switch — Flutter App

> Product name: **Switch** (formerly Mobile VS). Bundle IDs and package names still use the old name until the code/native-config sweep.

The phone half. Pair with a VS Code workspace, then see recent commands live, tap-to-run scripts, and get a push when a build finishes.

## Run

```bash
flutter pub get
flutter run
```

For local testing against a relay on your dev machine:
- Android emulator: relay URL is `ws://10.0.2.2:8787` (10.0.2.2 is the emulator's alias for the host).
- iOS simulator: `ws://localhost:8787`.
- Real device on LAN: `ws://<your-dev-machine-ip>:8787`.

## Files

- [lib/main.dart](lib/main.dart) — app bootstrap; routes to pair or home based on stored token.
- [lib/state.dart](lib/state.dart) — Riverpod providers; `SessionController` merges relay events into UI state.
- [lib/models/protocol.dart](lib/models/protocol.dart) — protocol types mirroring [../docs/protocol.md](../docs/protocol.md).
- [lib/services/relay_client.dart](lib/services/relay_client.dart) — reconnecting WebSocket client.
- [lib/services/pairing_api.dart](lib/services/pairing_api.dart) — HTTP calls for `/pair/complete` and `/push/register`.
- [lib/services/storage.dart](lib/services/storage.dart) — device token + relay URL in `shared_preferences`.
- [lib/screens/pairing_screen.dart](lib/screens/pairing_screen.dart) — manual code entry + QR scanner.
- [lib/screens/home_screen.dart](lib/screens/home_screen.dart) — workspace card, quick-run chips, command history.

## Not yet done

- Firebase init + push token registration (needs `google-services.json` / `GoogleService-Info.plist`).
- v3 terminal screen with `xterm.dart`.
- iOS background push handler.
