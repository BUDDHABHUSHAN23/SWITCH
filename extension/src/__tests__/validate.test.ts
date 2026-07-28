import { MAX_FRAME_BYTES, MAX_STRING_LEN, validateFrame } from "../validate";

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

function env(over: Partial<Record<string, unknown>> = {}, payload: unknown = { x: 1 }): string {
  const base = { v: 1, id: "abc", type: "ping", ts: Date.now(), src: "app", payload };
  return JSON.stringify({ ...base, ...over });
}

function main(): void {
  // happy path
  {
    const r = validateFrame(env());
    assert(r.ok, "happy path rejected");
  }

  // rejects with specific codes
  const bads: Array<[string, string]> = [
    [env({ v: 2 }), "frame.version_mismatch"],
    [env({ id: "" }), "frame.bad_id"],
    [env({ id: "x".repeat(65) }), "frame.bad_id"],
    [env({ type: "unknown:thing" }), "frame.unknown_type"],
    [env({ ts: "now" }), "frame.bad_ts"],
    [env({ ts: -1 }), "frame.bad_ts"],
    [env({ src: "server" }), "frame.bad_src"],
    [env({ payload: null }), "frame.bad_payload"],
    [env({}, { big: "x".repeat(MAX_STRING_LEN + 1) }), "payload.string_too_long"],
    [env({}, { many: new Array(600).fill(1) }), "payload.array_too_long"],
    ["{malformed", "frame.malformed_json"],
    ["null", "frame.not_object"],
    ["[]", "frame.not_object"],
  ];
  for (const [raw, code] of bads) {
    const r = validateFrame(raw);
    assert(!r.ok, `expected reject: ${raw.slice(0, 50)}`);
    if (!r.ok) assert(r.error.code === code, `wanted ${code}, got ${r.error.code}`);
  }

  // size cap
  {
    const big = "a".repeat(MAX_FRAME_BYTES + 1);
    const r = validateFrame(big);
    assert(!r.ok, "size cap not enforced");
    if (!r.ok) assert(r.error.code === "frame.too_large", `wanted frame.too_large, got ${r.error.code}`);
  }

  console.log("validate tests passed");
}

try {
  main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
