import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { WebSocketServer, WebSocket } from "ws";
import { ulid } from "ulid";
import { SessionRegistry } from "./sessions";
import { PairingBroker } from "./pairing";
import { LogOnlyPushProvider, PushTarget } from "./push";
import { AiProvider, AnthropicAiProvider, MockAiProvider, AiFixRequest } from "./ai";
import { Envelope, HelloPayload, PROTOCOL_VERSION } from "./protocol";
import { MAX_FRAME_BYTES, validateFrame } from "./validate";
import { log } from "./logger";

const SIM_HTML_PATH =
  process.env.SIM_HTML_PATH ??
  path.resolve(__dirname, "..", "..", "tools", "phone-sim.html");
const BOOT_TIME = Date.now();

const PORT = Number(process.env.PORT ?? 8787);
const sessions = new SessionRegistry();
const pairing = new PairingBroker(sessions);
const push = new LogOnlyPushProvider();
const fcmByDevice = new Map<string, PushTarget>();

const ai: AiProvider = process.env.ANTHROPIC_API_KEY
  ? new AnthropicAiProvider(process.env.ANTHROPIC_API_KEY, process.env.AI_MODEL)
  : new MockAiProvider();
log.info("ai provider selected", {
  provider: process.env.ANTHROPIC_API_KEY ? "anthropic" : "mock",
  model: process.env.AI_MODEL,
});

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? "*")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function corsFor(origin: string | undefined): string | null {
  if (ALLOWED_ORIGINS.includes("*")) return "*";
  if (!origin) return null;
  return ALLOWED_ORIGINS.includes(origin) ? origin : null;
}

const server = http.createServer(async (req, res) => {
  const originHeader = req.headers.origin;
  const cors = corsFor(originHeader);
  if (cors) res.setHeader("access-control-allow-origin", cors);
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("referrer-policy", "no-referrer");
  if (req.method === "OPTIONS") {
    res.writeHead(cors ? 204 : 403);
    return res.end();
  }
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  try {
    if (req.method === "POST" && url.pathname === "/pair/init") {
      const body = await readJson(req);
      const fingerprint = String(body?.fingerprint ?? "");
      const label = String(body?.label ?? "workspace");
      if (!fingerprint) return sendJson(res, 400, { error: "fingerprint required" });
      const result = pairing.init(fingerprint, label);
      return sendJson(res, 200, {
        code: result.code,
        expiresIn: result.expiresIn,
        qr: `mobilevs://pair?code=${result.code}`,
      });
    }
    if (req.method === "POST" && url.pathname === "/pair/complete") {
      const body = await readJson(req);
      const code = String(body?.code ?? "");
      const label = String(body?.label ?? "phone");
      const existing = body?.existingDeviceToken ? String(body.existingDeviceToken) : undefined;
      const ip = (req.socket.remoteAddress ?? "unknown").replace(/^::ffff:/, "");
      const result = pairing.complete(code, label, ip, existing);
      if ("error" in result) return sendJson(res, 400, { error: result.error });
      return sendJson(res, 200, {
        deviceToken: result.deviceToken,
        fingerprint: result.fingerprint,
        linked: result.linked,
      });
    }
    if (req.method === "GET" && url.pathname === "/pair/status") {
      const code = url.searchParams.get("code") ?? "";
      return sendJson(res, 200, pairing.status(code));
    }
    if (req.method === "POST" && url.pathname === "/push/register") {
      const body = await readJson(req);
      const deviceToken = String(body?.deviceToken ?? "");
      const fcmToken = String(body?.fcmToken ?? "");
      const platform = body?.platform === "ios" ? "ios" : "android";
      if (!deviceToken || !fcmToken) return sendJson(res, 400, { error: "missing fields" });
      fcmByDevice.set(deviceToken, { deviceToken, fcmToken, platform });
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === "GET" && url.pathname === "/health") {
      const mem = process.memoryUsage();
      return sendJson(res, 200, {
        ok: !shuttingDown,
        status: shuttingDown ? "draining" : "ready",
        uptimeSec: Math.round((Date.now() - BOOT_TIME) / 1000),
        connections: wss?.clients?.size ?? 0,
        aiProvider: process.env.ANTHROPIC_API_KEY ? "anthropic" : "mock",
        protocolVersion: PROTOCOL_VERSION,
        rss: mem.rss,
        heapUsed: mem.heapUsed,
      });
    }
    if (req.method === "GET" && (url.pathname === "/sim" || url.pathname === "/")) {
      try {
        const html = fs.readFileSync(SIM_HTML_PATH);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(html);
      } catch {
        return sendJson(res, 500, { error: "sim_html_not_found" });
      }
    }
    sendJson(res, 404, { error: "not_found" });
  } catch (err) {
    sendJson(res, 500, { error: (err as Error).message });
  }
});

const wss = new WebSocketServer({
  server,
  maxPayload: MAX_FRAME_BYTES,
  perMessageDeflate: false,
});

function describe(ws: WebSocket): string {
  const dev = sessions.deviceOf(ws);
  if (dev) return `${dev.kind}:${dev.token.slice(0, 8)}`;
  return "unauthed";
}

wss.on("connection", (ws) => {
  let authed = false;
  const bootTimer = setTimeout(() => {
    if (!authed) ws.close(4401, "hello timeout");
  }, 5000);

  ws.on("message", (raw) => {
    const text = raw.toString();
    const check = validateFrame(text);
    if (!check.ok) {
      log.warn("ws frame rejected", { peer: describe(ws), code: check.error.code, detail: check.error.message });
      sendEnv(ws, "error", { ...check.error, retriable: false });
      // Repeated bad frames from unauthed peer → drop.
      if (!authed && check.error.code !== "auth.version_mismatch") ws.close(4400, check.error.code);
      return;
    }
    const env: Envelope = check.env;
    if (env.v !== PROTOCOL_VERSION) {
      sendEnv(ws, "error", {
        code: "auth.version_mismatch",
        message: `relay speaks v${PROTOCOL_VERSION}`,
        retriable: false,
      });
      ws.close();
      return;
    }
    if (!authed) {
      if (env.type !== "hello") return;
      const payload = env.payload as HelloPayload & { activeFingerprint?: string };
      const device = sessions.deviceByToken(payload.deviceToken);
      if (!device) {
        sendEnv(ws, "error", {
          code: "auth.invalid_token",
          message: "unknown or revoked token",
          retriable: false,
        });
        ws.close(4401, "invalid token");
        return;
      }
      if (payload.fingerprint && device.kind === "ext") {
        device.fingerprints.add(payload.fingerprint);
      }
      const preferred = payload.activeFingerprint ?? payload.fingerprint;
      const session = sessions.attach(ws, device, preferred);
      if (!session) {
        sendEnv(ws, "error", {
          code: "session.no_workspace",
          message: "device has no paired workspaces",
          retriable: false,
        });
        ws.close();
        return;
      }
      authed = true;
      clearTimeout(bootTimer);
      sendEnv(ws, "hello:ack", {
        sessionId: session.fingerprint,
        peer: peerStatus(device.kind, session),
        serverCursor: session.cursor,
      });
      if (device.kind === "app") {
        sendEnv(ws, "workspace:list", {
          workspaces: sessions.workspacesForDevice(device.token),
          active: session.fingerprint,
        });
      }
      if (payload.sinceCursor !== undefined) {
        for (const buffered of sessions.replayFrom(session, payload.sinceCursor)) {
          ws.send(JSON.stringify(buffered.env));
        }
      }
      return;
    }

    // Authed path.
    if (env.type === "push:notify") {
      dispatchPush(ws, env.payload as { title: string; body: string; data: Record<string, string> });
      return;
    }
    if (env.type === "ping") {
      sendEnv(ws, "pong", env.payload);
      return;
    }
    if (env.type === "ai:fix-request") {
      void handleAiFixRequest(ws, env.payload as AiFixRequest);
      return;
    }
    if (env.type === "session:switch") {
      const p = env.payload as { fingerprint: string };
      const s = sessions.switchFingerprint(ws, p.fingerprint);
      if (!s) {
        sendEnv(ws, "error", {
          code: "session.switch_denied",
          message: "not paired with that workspace",
          retriable: false,
        });
        return;
      }
      const dev = sessions.deviceOf(ws);
      sendEnv(ws, "hello:ack", {
        sessionId: s.fingerprint,
        peer: peerStatus(dev?.kind ?? "app", s),
        serverCursor: s.cursor,
      });
      if (dev?.kind === "app") {
        sendEnv(ws, "workspace:list", {
          workspaces: sessions.workspacesForDevice(dev.token),
          active: s.fingerprint,
        });
      }
      return;
    }
    sessions.route(ws, env);
  });

  ws.on("close", () => {
    clearTimeout(bootTimer);
    sessions.detach(ws);
  });
});

async function handleAiFixRequest(ws: WebSocket, req: AiFixRequest): Promise<void> {
  try {
    const response = await ai.fix(req);
    sendEnv(ws, "ai:fix-diff", response);
  } catch (err) {
    log.error("ai fix failed", { error: (err as Error).message });
    sendEnv(ws, "error", {
      code: "ai.fix_failed",
      message: (err as Error).message,
      retriable: true,
    });
  }
}

function dispatchPush(fromWs: WebSocket, payload: { title: string; body: string; data: Record<string, string> }): void {
  const sender = sessions.deviceOf(fromWs);
  if (!sender) return;
  const session = sessions.activeSessionOf(fromWs);
  if (!session) return;
  for (const phone of session.phones) {
    const phoneDevice = sessions.deviceOf(phone);
    if (!phoneDevice) continue;
    const target = fcmByDevice.get(phoneDevice.token);
    if (!target) continue;
    void push.send(target, payload);
  }
}

function peerStatus(kind: "ext" | "app", session: ReturnType<SessionRegistry["session"]>) {
  if (!session) return null;
  if (kind === "ext") {
    const phone = [...session.phones][0];
    return phone ? { kind: "app" as const, online: true, label: "phone" } : null;
  }
  return session.ext ? { kind: "ext" as const, online: true, label: "VS Code" } : null;
}

function sendEnv(ws: WebSocket, type: string, payload: unknown): void {
  ws.send(
    JSON.stringify({
      v: PROTOCOL_VERSION,
      id: ulid(),
      type,
      ts: Date.now(),
      src: "relay",
      payload,
    }),
  );
}

function sendJson(res: http.ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const MAX_HTTP_BODY = 32 * 1024; // 32 KB — pair endpoints only carry small JSON

function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;
    req.on("data", (c: Buffer) => {
      if (aborted) return;
      total += c.length;
      if (total > MAX_HTTP_BODY) {
        aborted = true;
        reject(new Error(`body too large (>${MAX_HTTP_BODY} bytes)`));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (aborted) return;
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

let shuttingDown = false;
server.listen(PORT, () => {
  log.info("relay listening", { port: PORT, allowedOrigins: ALLOWED_ORIGINS });
});

// Optional connection-count instrumentation
setInterval(() => {
  const size = wss.clients.size;
  if (size > 0) log.debug("ws connections", { count: size });
}, 60_000).unref();

function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info("shutdown initiated", { signal });
  // Stop accepting new HTTP connections.
  server.close(() => log.info("http server closed"));
  // Close all WS with 1001 "going away".
  wss.clients.forEach((c) => {
    try { c.close(1001, "server shutting down"); } catch { /* ignore */ }
  });
  wss.close(() => log.info("ws server closed"));
  // Hard exit if anything is still hanging.
  setTimeout(() => {
    log.warn("forcing exit after grace period");
    process.exit(0);
  }, 5000).unref();
}

process.on("SIGINT",  () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("uncaughtException", (err) => {
  log.error("uncaughtException", { error: err.message, stack: err.stack });
});
process.on("unhandledRejection", (reason) => {
  log.error("unhandledRejection", { reason: String(reason) });
});
