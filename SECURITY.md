# Switch — Security

> Product name: **Switch** (formerly Mobile VS). Command palette entries and code identifiers referenced below still use the old name until the code rename lands.

## Threat model

Switch wires a dev machine to a phone through a public relay. That's five real trust boundaries. Each is documented below with the specific attacks we care about, the mitigations that live in this codebase, and the gaps that still exist.

### Trust boundaries

1. **VS Code extension ↔ relay** (WSS)
2. **Phone app ↔ relay** (WSS + HTTPS)
3. **Relay operator ↔ users** (the operator sees every plaintext frame it routes)
4. **AI provider ↔ users** (the LLM sees whatever context Mobile VS chose to send)
5. **Public internet ↔ relay** (the pairing endpoints are unauthenticated by design)

### Assumptions

- WSS/HTTPS in prod (the relay does not include a TLS terminator — front it with Caddy / nginx / a cloud LB).
- The user's dev machine is trusted. If it's compromised, the game is up anyway; Switch makes no attempt to protect from a rooted OS.
- The user's phone is trusted. Losing your phone gives an attacker your active pairings until you revoke.

---

## Attack surface & mitigations

### A. Pairing brute force
An attacker guesses 6-digit codes to steal a pairing.

- Codes are single-use, 5-minute TTL.
- Per-IP rate limit: 5 attempts per minute for `POST /pair/complete` (see [`relay/src/pairing.ts`](relay/src/pairing.ts)).
- 10^6 code space, 5-minute windows, 5 attempts/min → probability per session ≈ 2.5 × 10⁻⁵.
- **Gap**: no distributed rate limit. A botnet with rotating IPs can still burn attempts. Behind a real reverse proxy, use fail2ban / cloudflare turnstile in front.

### B. Relay operator sees everything
The relay routes plaintext JSON frames between the desktop and the phone.

- Command lines, terminal output tail, AI fix requests (including file context), and diffs all pass through the relay in the clear.
- **Recommendation**: for anything sensitive, self-host the relay. The public relay is for personal use / demo.
- **Gap**: no end-to-end encryption between extension and phone. Adding it is a real feature: a Diffie–Hellman on the initial `hello` and per-frame AEAD. Deferred until there's demand for the hosted mode.

### C. Command injection via `cmd:run`
The phone could try to run arbitrary shell.

- Extension only accepts `cmd:run` with an allowlisted `scriptId` (auto-detected from `package.json`, `Makefile`, or user's `.vscode/mobile-vs.json`).
- Raw commands (`cmd:run { raw }`) are disabled by default; enabling requires `mobileVs.allowRawCommands = true` in the *desktop* settings, not the phone.
- The `scriptId` is resolved locally on the extension side; the phone never sees or sends raw shell.

### D. AI fix data egress
LLM providers see whatever context we send in an `ai:fix-request`.

- **Path filter**: [`contextFilter.ts`](extension/src/contextFilter.ts) blocks `.env`, `.envrc`, secrets/credentials files, SSH/AWS/GH configs, and known key extensions before they leave the machine.
- **Content redaction**: files that pass the path filter have API keys, tokens, and PEM blocks redacted in-line via regex (`«redacted»` marker). See `SECRET_LINE_PATTERNS`.
- Only files referenced in a failing stack trace are considered as context. No wildcard workspace scans.
- Size caps: 3 files max, 8 KB per file, 20 KB total per request.
- **Gap**: regex-based secret detection is inherently incomplete. Anyone shipping actually-sensitive code through the AI-fix flow should self-host both the relay and a private inference endpoint.

### E. Malicious `edit:apply`
A compromised phone (or a compromised relay) could inject arbitrary edits.

- Every `edit:apply` prompts a **modal dialog** on the desktop with the diff preview before any file is written (`vscode.window.showInformationMessage(..., { modal: true, detail: <diff> })`).
- Hunks that don't match current file contents are rejected server-side (extension) before the dialog appears.
- The user must explicitly click **Apply** for each file; the default action is **Reject**.
- No auto-save on apply — writes are performed as a `WorkspaceEdit`, giving the standard VS Code undo history.

### F. Frame injection / DoS
Malformed or oversize WS frames from a peer.

- Envelope schema validation on every inbound frame ([`validate.ts`](relay/src/validate.ts) on relay; [`validate.ts`](extension/src/validate.ts) on extension).
- Frame size cap: 256 KB. Per-string cap: 16 KB. Per-array cap: 500 items.
- Unauthed peers get disconnected on the second bad frame (except version mismatches, which get an error frame first).
- HTTP body cap on pair / push endpoints: 32 KB.
- `perMessageDeflate` disabled to remove the "zip bomb" attack surface.

### G. Cross-origin abuse
Web pages could try to hit the relay from a browser.

- `ALLOWED_ORIGINS` env var controls the CORS allowlist. Default `*` (dev). In prod, set to `https://sim.your-domain,https://app.your-domain`.
- Security headers on every HTTP response: `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: no-referrer`.
- WebSocket has no CORS; use the `Origin` header check in a reverse proxy if you care.

### H. Token theft
`deviceToken` in flight or at rest.

- Tokens are 32-byte random, opaque, stored:
  - Extension: `SecretStorage` (OS keychain).
  - Flutter app: `shared_preferences` (Android) / `NSUserDefaults` (iOS). **Move to Keychain/KeyStore for real production** — a known gap.
  - Browser sim: `localStorage`. Fine for dev, never for prod.
- Tokens are revocable from the extension via **Mobile VS: Manage Paired Devices**. Sim: settings drawer → **Unpair** per workspace, or **Clear all pairings**.

### I. Phone lost / stolen
- Revoke tokens from the desktop (**Mobile VS: Manage Paired Devices**). Currently client-side only; a proper revoke needs to hit the relay to invalidate the token in the device map. **Gap.**

---

## Fixed / verified in code

- ✅ WS envelope validator (relay + extension) — [`validate.test.ts`](extension/src/__tests__/validate.test.ts)
- ✅ Pairing broker rate limit + code expiry — [`pairing.test.ts`](relay/src/__tests__/pairing.test.ts)
- ✅ Sensitive-file filter + secret redaction — [`contextBundler.test.ts`](extension/src/__tests__/contextBundler.test.ts)
- ✅ `edit:apply` requires user confirmation
- ✅ HTTP body + WS frame size caps
- ✅ CORS allowlist + security headers
- ✅ Session routing isolation — [`sessions.test.ts`](relay/src/__tests__/sessions.test.ts)

## Known gaps (not fixed)

- ❌ End-to-end encryption ext ↔ app (relay sees plaintext)
- ❌ Server-side token revocation
- ❌ iOS / Android keychain storage for `deviceToken` in the Flutter app
- ❌ Distributed rate limit (single-node in-memory)
- ❌ Structured audit log with signed entries

Report anything else to the repo's issue tracker.
