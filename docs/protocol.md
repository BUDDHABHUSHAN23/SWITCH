# Wire protocol — v1

All messages are JSON, one message per WebSocket frame. Encoded in UTF-8, no compression at v1.

## Envelope

```ts
interface Envelope<T = unknown> {
  v: 1;                     // protocol version — fail-closed on mismatch
  id: string;               // ULID; correlates request → response
  type: MessageType;        // see below
  ts: number;               // ms since epoch, sender's clock
  src: "ext" | "app" | "relay";
  payload: T;
}
```

## Message types

### `hello`
First frame after WS open. Auth + resume.

```ts
{
  deviceToken: string;              // opaque, issued at pairing
  fingerprint?: string;             // workspaceFingerprint (ext only)
  sinceCursor?: number;             // for replay after reconnect
  clientVersion: string;            // "ext@0.1.0" or "app@0.1.0"
}
```

### `hello:ack`
Relay → client. Confirms auth and reports peer status.

```ts
{
  sessionId: string;
  peer: { kind: "ext" | "app"; online: boolean; label: string } | null;
  serverCursor: number;             // relay's current cursor for this session
}
```

### `pair:request`
App → relay. Only valid on unauthenticated connections.

```ts
{ code: string; }                   // 6-digit
```

### `pair:complete`
Relay → both peers.

```ts
{
  deviceToken: string;
  peer: { kind: "ext" | "app"; label: string };
}
```

### `workspace:info`
Ext → app. Sent right after pairing, and on workspace change.

```ts
{
  name: string;                     // "my-project"
  root: string;                     // absolute path
  git: { branch: string; dirty: number } | null;
  scripts: Array<{ id: string; label: string; source: "npm" | "make" | "just" | "user" }>;
}
```

### `cmd:start`
Ext → app.

```ts
{
  terminalId: string;
  terminalName: string;
  commandLine: string;
  startedAt: number;
}
```

### `cmd:end`
Ext → app.

```ts
{
  terminalId: string;
  commandLine: string;
  exitCode: number | null;
  startedAt: number;
  endedAt: number;
}
```

### `cmd:tail`
Ext → app. Sent alongside `cmd:end` when exit code is non-zero (or configured to always).

```ts
{
  terminalId: string;
  lines: string[];                  // last N (default 40) lines, ANSI-stripped
}
```

### `cmd:run`
App → ext.

```ts
{
  scriptId?: string;                // resolved locally against workspace scripts
  raw?: string;                     // only accepted if raw-command allowlist bit set
  terminalId?: string;              // if omitted, reuse last or create new
}
```

### `cmd:cancel`
App → ext.

```ts
{ terminalId: string; }
```

### `term:attach` / `term:detach`
App → ext. Opt into live byte streaming for a terminal.

```ts
// attach
{ terminalId: string; cols: number; rows: number; }
// detach
{ terminalId: string; }
```

### `term:data`
Bidirectional once attached. Raw pty bytes, base64.

```ts
{ terminalId: string; data: string; }   // base64
```

### `push:notify`
Ext → relay. Ext asks relay to emit an FCM/APNs push (used when app is backgrounded).

```ts
{
  title: string;
  body: string;
  data: Record<string, string>;     // exit code, terminalId, etc. — for tap-to-open
}
```

### `ping` / `pong`
Any → any. 30s heartbeat.

```ts
// ping
{ nonce: string; }
// pong
{ nonce: string; }                  // must echo
```

### `error`
Any → any. Non-fatal problem report.

```ts
{
  code: string;                     // e.g. "pair.invalid_code", "run.script_not_found"
  message: string;
  retriable: boolean;
}
```

## Reserved error codes

| Code                     | Meaning                                                     |
| ------------------------ | ----------------------------------------------------------- |
| `auth.invalid_token`     | Device token unknown or revoked. Client should re-pair.     |
| `auth.version_mismatch`  | `v` in envelope not supported.                              |
| `pair.invalid_code`      | Pairing code expired or wrong.                              |
| `pair.rate_limited`      | Too many pair attempts from this IP.                        |
| `run.script_not_found`   | `scriptId` not in current workspace allowlist.              |
| `run.raw_disabled`       | Raw command sent but raw-command allowlist bit is off.      |
| `session.no_peer`        | Message routed to peer that isn't online.                   |
| `session.resync_needed`  | `sinceCursor` older than replay buffer. Client must resync. |
