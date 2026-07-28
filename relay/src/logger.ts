/**
 * Zero-dep structured logger. Emits JSON lines to stdout in prod
 * (LOG_FORMAT=json), pretty-prints to stderr in dev. Adds a single
 * `ts`, `level`, `msg`, and any structured fields the caller supplies.
 *
 * Chose zero-dep because pino/winston pull deps we don't need. Swap for
 * pino if we ever want serializers/redaction beyond what's here.
 */

export type Level = "debug" | "info" | "warn" | "error";

const LEVEL_RANK: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const configuredLevel: Level = ((): Level => {
  const raw = (process.env.LOG_LEVEL ?? "info").toLowerCase();
  return (["debug", "info", "warn", "error"].includes(raw) ? raw : "info") as Level;
})();
const JSON_MODE = (process.env.LOG_FORMAT ?? (process.env.NODE_ENV === "production" ? "json" : "pretty")) === "json";

const COLOR: Record<Level, string> = {
  debug: "\x1b[36m",
  info: "\x1b[32m",
  warn: "\x1b[33m",
  error: "\x1b[31m",
};
const RESET = "\x1b[0m";

function emit(level: Level, msg: string, fields?: Record<string, unknown>): void {
  if (LEVEL_RANK[level] < LEVEL_RANK[configuredLevel]) return;
  const record = { ts: new Date().toISOString(), level, msg, ...fields };
  if (JSON_MODE) {
    process.stdout.write(JSON.stringify(record) + "\n");
    return;
  }
  const color = COLOR[level];
  const extras = fields && Object.keys(fields).length
    ? " " + Object.entries(fields).map(([k, v]) => `${k}=${formatVal(v)}`).join(" ")
    : "";
  process.stderr.write(`${color}${level.toUpperCase().padEnd(5)}${RESET} ${record.ts} ${msg}${extras}\n`);
}

function formatVal(v: unknown): string {
  if (v === null || v === undefined) return String(v);
  if (typeof v === "string") return v.includes(" ") ? JSON.stringify(v) : v;
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export const log = {
  debug: (msg: string, fields?: Record<string, unknown>) => emit("debug", msg, fields),
  info:  (msg: string, fields?: Record<string, unknown>) => emit("info", msg, fields),
  warn:  (msg: string, fields?: Record<string, unknown>) => emit("warn", msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => emit("error", msg, fields),
};

export function child(base: Record<string, unknown>): typeof log {
  return {
    debug: (msg, f) => log.debug(msg, { ...base, ...f }),
    info:  (msg, f) => log.info(msg,  { ...base, ...f }),
    warn:  (msg, f) => log.warn(msg,  { ...base, ...f }),
    error: (msg, f) => log.error(msg, { ...base, ...f }),
  };
}
