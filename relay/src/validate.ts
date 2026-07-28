import { Envelope, MessageType, PROTOCOL_VERSION } from "./protocol";

/**
 * Envelope + per-type payload validation. Fail-closed: unknown / malformed
 * frames are dropped with a specific error code so we can audit them.
 *
 * Design: cheap. Called on every inbound WS frame. Zero allocation for the
 * happy path (only builds an error object on failure).
 */

export const MAX_FRAME_BYTES = 256 * 1024; // 256 KB per frame
export const MAX_STRING_LEN = 16 * 1024;
export const MAX_ARRAY_LEN = 500;

const KNOWN_TYPES: ReadonlySet<MessageType> = new Set<MessageType>([
  "hello", "hello:ack", "pair:request", "pair:complete", "workspace:info",
  "cmd:start", "cmd:end", "cmd:tail", "cmd:run", "cmd:cancel",
  "activity:update", "widget:snapshot", "prompt:detected", "prompt:response",
  "nav:goto", "ai:fix-request", "ai:fix-diff", "edit:apply", "edit:applied",
  "session:switch", "workspace:list",
  "term:attach", "term:detach", "term:data",
  "push:notify", "ping", "pong", "error",
]);

const KNOWN_SRC = new Set(["ext", "app", "relay"]);

export interface ValidationError {
  code: string;
  message: string;
}

export function validateFrame(raw: string): { ok: true; env: Envelope } | { ok: false; error: ValidationError } {
  if (raw.length > MAX_FRAME_BYTES) {
    return err("frame.too_large", `frame ${raw.length} > ${MAX_FRAME_BYTES}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return err("frame.malformed_json", "not JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return err("frame.not_object", "envelope must be an object");
  }
  const o = parsed as Record<string, unknown>;
  if (o.v !== PROTOCOL_VERSION) {
    return err("frame.version_mismatch", `expected v=${PROTOCOL_VERSION}, got ${String(o.v)}`);
  }
  if (typeof o.id !== "string" || o.id.length === 0 || o.id.length > 64) {
    return err("frame.bad_id", "id must be a non-empty string ≤64 chars");
  }
  if (typeof o.type !== "string" || !KNOWN_TYPES.has(o.type as MessageType)) {
    return err("frame.unknown_type", `type=${String(o.type)}`);
  }
  if (typeof o.ts !== "number" || !Number.isFinite(o.ts) || o.ts < 0) {
    return err("frame.bad_ts", "ts must be a non-negative finite number");
  }
  if (typeof o.src !== "string" || !KNOWN_SRC.has(o.src)) {
    return err("frame.bad_src", `src=${String(o.src)}`);
  }
  if (typeof o.payload !== "object" || o.payload === null) {
    return err("frame.bad_payload", "payload must be an object");
  }
  const bounds = checkBounds(o.payload as Record<string, unknown>);
  if (bounds) return err(bounds.code, bounds.message);
  return { ok: true, env: o as unknown as Envelope };
}

function checkBounds(payload: Record<string, unknown>): ValidationError | null {
  for (const [k, v] of Object.entries(payload)) {
    if (typeof v === "string" && v.length > MAX_STRING_LEN) {
      return { code: "payload.string_too_long", message: `${k}: ${v.length} > ${MAX_STRING_LEN}` };
    }
    if (Array.isArray(v) && v.length > MAX_ARRAY_LEN) {
      return { code: "payload.array_too_long", message: `${k}: ${v.length} > ${MAX_ARRAY_LEN}` };
    }
  }
  return null;
}

function err(code: string, message: string): { ok: false; error: ValidationError } {
  return { ok: false, error: { code, message } };
}
