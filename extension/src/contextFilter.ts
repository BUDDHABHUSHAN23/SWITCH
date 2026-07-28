/**
 * Files matching any of these patterns are NEVER sent to an AI provider,
 * even if a stack trace referenced them. This is the last line of defence
 * before source contents leave the machine — err on the side of blocking.
 *
 * Pure module (no vscode import) so it can be unit-tested in plain node.
 * Paths from either OS are handled — a Windows path may reach a Linux relay
 * via the wire, so we split on both separators rather than trusting
 * path.basename's platform-specific behaviour.
 */
const SENSITIVE_BASENAMES: readonly RegExp[] = [
  /^\.env(\..+)?$/i,
  /^\.envrc$/i,
  /^secrets?\..+$/i,
  /^credentials?\..+$/i,
  /^service[-_]?account.*\.json$/i,
  /^google[-_]?services\.json$/i,
  /.*[.](pem|key|crt|p12|pfx|keystore|jks)$/i,
  /^id_(rsa|ed25519|ecdsa|dsa)$/i,
  /^\.pgpass$/i,
  /^\.netrc$/i,
  /^\.npmrc$/i,
  /^\.pypirc$/i,
];
const SENSITIVE_PATH_MARKERS: readonly string[] = [
  "/.ssh/",
  "\\.ssh\\",
  "/.aws/",
  "\\.aws\\",
  "/.config/gh/",
  "\\.config\\gh\\",
  "/.docker/config.json",
];

const SECRET_LINE_PATTERNS: readonly RegExp[] = [
  /\b[A-Z_]*(API|SECRET|TOKEN|PASSWORD|PRIVATE)_?KEY[A-Z_]*\s*[:=]\s*['"][^'"]{8,}['"]/gi,
  /\b(sk|xoxb|xoxp|ghp|gho|ghs|glpat|AKIA)[-_]?[A-Za-z0-9_]{16,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export function isSensitivePath(filePath: string): boolean {
  const base = filePath.split(/[\\/]/).pop() ?? "";
  if (SENSITIVE_BASENAMES.some((rx) => rx.test(base))) return true;
  const norm = filePath.toLowerCase();
  return SENSITIVE_PATH_MARKERS.some((marker) => norm.includes(marker.toLowerCase()));
}

export function redactSecrets(text: string): string {
  let out = text;
  for (const rx of SECRET_LINE_PATTERNS) out = out.replace(rx, "«redacted»");
  return out;
}
