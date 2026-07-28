import { parseHits } from "../hitParser";

// Vanilla assertions — this file is meant to be run manually with `ts-node`
// or wired into whatever runner the repo picks up later. Keeps the parser
// honest against real-world output samples.

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

const ROOT = "/repo";

function eq(actual: unknown, expected: unknown, msg: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  assert(a === e, `${msg}\n  expected ${e}\n  actual   ${a}`);
}

// Jest / Vitest stack frame
{
  const lines = [
    "  ● Cart › adds items",
    "    at Object.<anonymous> (/repo/src/cart.test.ts:47:12)",
  ];
  const hits = parseHits(lines, ROOT);
  assert(hits.some((h) => h.file === "/repo/src/cart.test.ts" && h.line === 47), "jest hit not found");
}

// Pytest
{
  const lines = [
    "tests/test_orders.py:33: in test_place_order",
    "    assert response.status_code == 200",
  ];
  const hits = parseHits(lines, ROOT);
  assert(hits.some((h) => h.file === "/repo/tests/test_orders.py" && h.line === 33), "pytest hit not found");
}

// Go
{
  const lines = [
    "--- FAIL: TestOrder (0.12s)",
    "\t/repo/order_test.go:81 +0x1a",
  ];
  const hits = parseHits(lines, ROOT);
  assert(hits.some((h) => h.file.endsWith("/order_test.go") && h.line === 81), "go hit not found");
}

// Node_modules should be filtered out
{
  const lines = [
    "    at Object.<anonymous> (/repo/node_modules/jest-runner/build/index.js:100:1)",
    "    at Object.<anonymous> (/repo/src/user.ts:5:1)",
  ];
  const hits = parseHits(lines, ROOT);
  assert(!hits.some((h) => h.file.includes("node_modules")), "node_modules leaked");
  assert(hits.some((h) => h.file === "/repo/src/user.ts"), "real hit missed");
}

// Dedup
{
  const lines = [
    "    at fn (/repo/a.ts:10:5)",
    "    at fn (/repo/a.ts:10:5)",
  ];
  const hits = parseHits(lines, ROOT);
  eq(hits.length, 1, "dedup failed");
}

console.log("hitParser tests passed");
