# Switch — Deployment

> Product name: **Switch** (formerly Mobile VS). Code identifiers, container names (`mobilevs-relay`), sample domains (`relay.mobilevs.example`), and command palette entries still use the old name — this doc reflects the current code until the rename sweep lands.

Everything you need to run the relay in production, in the order you'll actually do it.

---

## 1. Prerequisites

- A publicly reachable host with Docker.
- A domain (e.g. `relay.mobilevs.example`).
- A TLS certificate (Let's Encrypt via Caddy or Traefik is easiest).
- (Optional) an Anthropic API key if you want real AI fixes rather than the mock provider.
- (Optional) a Firebase project + service-account JSON if you want push notifications.

---

## 2. First deploy — Docker Compose

```bash
git clone <this repo>
cd MOBILE_VS
cp relay/.env.example relay/.env
# edit relay/.env — set at minimum:
#   ALLOWED_ORIGINS=https://your-sim-host,https://your-app-host
#   ANTHROPIC_API_KEY=…      (optional)
docker compose up -d --build
```

The relay listens on `8787` inside the container. Front it with a TLS-terminating reverse proxy — sample Caddyfile:

```caddy
relay.mobilevs.example {
    encode zstd gzip
    header {
        Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"
        Permissions-Policy "interest-cohort=()"
    }
    reverse_proxy localhost:8787 {
        # Preserve the client IP for the rate limiter
        header_up X-Forwarded-For {remote}
    }
}
```

Verify:

```bash
curl https://relay.mobilevs.example/health
# → {"ok":true,"status":"ready","uptimeSec":…,"connections":0,…}
```

---

## 3. Production checklist (before letting real users pair)

Every item is a live gap unless you check it off deliberately.

### Security
- [ ] `ALLOWED_ORIGINS` is a locked list (not `*`).
- [ ] TLS terminator in front of the relay (WSS + HTTPS).
- [ ] `HSTS` header + `Strict-Transport-Security` set at the proxy.
- [ ] `ANTHROPIC_API_KEY` is set via env / secrets manager, never committed.
- [ ] Firewall drops all inbound except 443.
- [ ] `docker compose ps` shows `read_only: true` and `no-new-privileges` (already in `docker-compose.yml`).
- [ ] Reverse proxy sets `X-Forwarded-For` so the per-IP rate limit sees real client IPs.

### Observability
- [ ] Logs are shipped somewhere (`docker logs -f mobilevs-relay` → your log stack). JSON format is on by default in the container.
- [ ] `/health` is polled by your load balancer / uptime monitor.
- [ ] Alert on: `ok=false`, `connections` sudden drop, restart loops.

### Resource limits
- [ ] Memory limit stays at 256 MB (compose default). Bump only if metrics justify it.
- [ ] Connection ceiling: nothing in-process caps concurrent WS. Front-proxy limit if you expect any load beyond hobby.

### Backups / state
- [ ] Nothing to back up. The relay is stateless — pairings live on the clients.
- [ ] A restart drops every WS and requires all clients to re-`hello` with their existing tokens (they do this automatically via reconnect logic).

### Extension distribution
- [ ] Marketplace publishing not covered here. For personal use, run the extension directly via F5 or `vsce package` → install the resulting `.vsix`.
- [ ] Set `mobileVs.relayUrl` in User Settings to your prod relay URL.

### App distribution
- [ ] Flutter app is not yet published to the App Store / Play Store. For personal use, `flutter run` on a connected device with the relay URL pre-configured in `main.dart`.
- [ ] Native widget / watch complication targets are not yet built (see [ARCHITECTURE.md §7](ARCHITECTURE.md#7-flutter-app-internals)).

---

## 4. Environment variables

All optional except where noted.

| Var                 | Default              | Meaning                                                                 |
| ------------------- | -------------------- | ----------------------------------------------------------------------- |
| `PORT`              | `8787`               | HTTP + WS listen port.                                                  |
| `LOG_LEVEL`         | `info`               | `debug` / `info` / `warn` / `error`.                                    |
| `LOG_FORMAT`        | `json` in NODE_ENV=production, `pretty` otherwise | Log record format.               |
| `ALLOWED_ORIGINS`   | `*`                  | Comma-separated allowlist for the CORS check on HTTP endpoints.         |
| `ANTHROPIC_API_KEY` | *(unset)*            | If set, real Anthropic calls; otherwise `MockAiProvider` returns stubs. |
| `AI_MODEL`          | `claude-sonnet-5`    | Anthropic model id used when `ANTHROPIC_API_KEY` is set.                |
| `SIM_HTML_PATH`     | *(auto)*             | Where the relay reads the phone simulator HTML from.                    |

---

## 5. Upgrade

Rolling upgrade is safe — clients auto-reconnect and re-`hello` with their tokens.

```bash
git pull
docker compose up -d --build --no-deps relay
```

If the protocol version has bumped (`v` in the envelope), clients on older versions get an `auth.version_mismatch` error and refuse to talk. Ship a phone app update *before* rolling the relay to a new `v`.

---

## 6. Uninstall / rollback

```bash
docker compose down
```

Nothing persists on disk (relay state is in-memory). Clients hold their `deviceToken`s and will just fail to reconnect until the relay is back.

---

## 7. Failure modes to expect in the wild

| Symptom                                             | Look here                                                                  |
| --------------------------------------------------- | -------------------------------------------------------------------------- |
| Phones spinning on "connecting…"                    | Relay `/health` down, or WSS blocked by an intermediate proxy.             |
| Every pair returns `pair.rate_limited`              | `X-Forwarded-For` not being passed by the proxy, so every request looks like the same IP. |
| AI fix returns generic placeholder                  | `ANTHROPIC_API_KEY` not set — falls back to `MockAiProvider`.              |
| Extension shows "no device token yet"               | User never ran `Mobile VS: Pair Phone`.                                    |
| Extension shows `auth.invalid_token`                | Token revoked or relay memory was cleared. Re-pair.                        |
| Live Activity / widget never appears                | Native target not built yet — v2.5 payload arrives but has no renderer.    |

See also [SECURITY.md](SECURITY.md) for the threat model and known gaps.
