#!/usr/bin/env node
/**
 * Runs every *.test.ts under src/__tests__ by compiling with tsc then
 * running each with node. No test framework — keeps deps minimal.
 * Tests use only stdlib assertions and stub any vscode API they touch
 * (in practice they exercise pure modules that don't touch vscode).
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "out-test");
const TESTS_DIR = path.join(ROOT, "src", "__tests__");

// Fresh compile every run.
fs.rmSync(OUT, { recursive: true, force: true });

const files = fs
  .readdirSync(TESTS_DIR)
  .filter((f) => f.endsWith(".test.ts"))
  .map((f) => path.join("src", "__tests__", f));
if (files.length === 0) {
  console.log("no tests found");
  process.exit(0);
}

// Compile all tests + the modules they import. tsc discovers imports.
execFileSync(
  "npx",
  [
    "tsc",
    "--outDir", "out-test",
    "--module", "commonjs",
    "--target", "ES2022",
    "--esModuleInterop",
    "--skipLibCheck",
    "--strict",
    "--noUnusedLocals", "false",
    "--noEmitOnError", "false",
    ...files,
  ],
  { cwd: ROOT, stdio: "inherit", shell: true },
);

let failed = 0;
for (const f of files) {
  const compiled = path.join(OUT, "__tests__", path.basename(f, ".ts") + ".js");
  if (!fs.existsSync(compiled)) {
    console.error(`missing compiled test: ${compiled}`);
    failed += 1;
    continue;
  }
  process.stdout.write(`▶ ${path.basename(f)} … `);
  try {
    execFileSync("node", [compiled], { cwd: ROOT, stdio: "inherit" });
  } catch {
    failed += 1;
  }
}

fs.rmSync(OUT, { recursive: true, force: true });

if (failed > 0) {
  console.error(`\n${failed} test file(s) failed`);
  process.exit(1);
}
console.log(`\nall test files passed`);
