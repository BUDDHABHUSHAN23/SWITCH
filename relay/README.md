# Switch — Relay

> Product name: **Switch** (formerly Mobile VS). Container and package identifiers still use the old name until the code sweep.

Small WebSocket server that both the VS Code extension and the phone dial *out* to, so neither side needs a public IP or port forwarding.

## Run

```bash
npm install
npm run dev          # ts-node-dev, hot reload, listens on 0.0.0.0:8787
# or
npm run build && npm start
```

Set `PORT` to change the port.

## HTTP endpoints

| Method | Path             | Body / query                              | Purpose                                          |
| ------ | ---------------- | ----------------------------------------- | ------------------------------------------------ |
| POST   | `/pair/init`     | `{ fingerprint }`                         | Extension creates a 6-digit pairing code.        |
| POST   | `/pair/complete` | `{ code, label }`                         | Phone submits the code and gets its device token.|
| GET    | `/pair/status`   | `?code=`                                  | Extension polls until the phone completes.       |
| POST   | `/push/register` | `{ deviceToken, fcmToken, platform }`     | Phone registers its FCM/APNs token.              |
| GET    | `/health`        | —                                         | Liveness.                                        |

## WebSocket

Any path — clients open a WS connection and send `hello` as the first frame:

```json
{ "v": 1, "id": "…", "type": "hello", "ts": …, "src": "ext",
  "payload": { "deviceToken": "…", "fingerprint": "…", "clientVersion": "ext@0.1.0" } }
```

Relay responds with `hello:ack`, then forwards any subsequent frames to the paired peer in the same session. See [../docs/protocol.md](../docs/protocol.md).

## Files

- [src/server.ts](src/server.ts) — HTTP endpoints + WS server.
- [src/sessions.ts](src/sessions.ts) — session/device registry, event ring buffer for reconnect replay.
- [src/pairing.ts](src/pairing.ts) — 6-digit code broker with 5-minute TTL and per-IP rate limit.
- [src/push.ts](src/push.ts) — FCM dispatcher (log-only stub in v1; swap for real FCM in v2).
