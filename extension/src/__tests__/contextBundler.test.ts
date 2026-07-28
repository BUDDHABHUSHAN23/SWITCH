import { isSensitivePath, redactSecrets } from "../contextFilter";

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

function main(): void {
  // — Sensitive path filter —
  const shouldBlock = [
    "/repo/.env",
    "/repo/.env.local",
    "/repo/.env.production",
    "C:\\repo\\.env",
    "/repo/secrets.json",
    "/repo/credentials.yml",
    "/repo/service-account.json",
    "/repo/service_account.json",
    "/repo/google-services.json",
    "/repo/foo.pem",
    "/repo/id_rsa",
    "/home/me/.ssh/id_ed25519",
    "/home/me/.aws/credentials",
    "C:\\Users\\me\\.aws\\credentials",
    "/root/.pgpass",
    "/root/.npmrc",
  ];
  for (const p of shouldBlock) {
    assert(isSensitivePath(p), `should block: ${p}`);
  }

  const shouldPass = [
    "/repo/src/index.ts",
    "/repo/README.md",
    "/repo/package.json",
    "/repo/tests/user.test.ts",
    "C:\\repo\\src\\App.tsx",
  ];
  for (const p of shouldPass) {
    assert(!isSensitivePath(p), `should NOT block: ${p}`);
  }

  // — Secret redaction —
  const cases: Array<[string, RegExp]> = [
    [
      `const config = { API_KEY: "sk-abcdef1234567890abcdef" };`,
      /«redacted»/,
    ],
    [
      `let token = "ghp_abcdefghijklmnopqrstuvwxyz1234567890";`,
      /«redacted»/,
    ],
    [
      `SECRET_KEY = 'AKIAIOSFODNN7EXAMPLE12345'`,
      /«redacted»/,
    ],
    [
      `-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAA...\n-----END RSA PRIVATE KEY-----`,
      /«redacted»/,
    ],
  ];
  for (const [input, want] of cases) {
    const out = redactSecrets(input);
    assert(want.test(out), `no redaction for: ${input.slice(0, 40)}…`);
    assert(!out.includes("sk-abcdef"), "sk- still visible");
  }

  // Innocent code untouched
  const clean = "const users = [{ id: 1, name: 'ada' }];";
  assert(redactSecrets(clean) === clean, "clean code was modified");

  console.log("contextBundler tests passed");
}

try {
  main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
