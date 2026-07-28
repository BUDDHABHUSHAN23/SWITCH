export interface TailHit {
  file: string;
  line: number;
  column?: number;
  snippet: string;
  runner: "generic" | "jest" | "vitest" | "pytest" | "go" | "rspec" | "ts";
}

interface Pattern {
  runner: TailHit["runner"];
  regex: RegExp;
  extract: (m: RegExpMatchArray) => { file: string; line: number; column?: number };
}

const PATTERNS: Pattern[] = [
  // Jest / Vitest — "at Object.<anonymous> (/abs/path/file.test.ts:47:12)"
  {
    runner: "jest",
    regex: /\bat\s+.+\s+\((.+?):(\d+):(\d+)\)/g,
    extract: (m) => ({ file: m[1], line: Number(m[2]), column: Number(m[3]) }),
  },
  // Node stack without function name — "    at /abs/path/file.ts:47:12"
  {
    runner: "ts",
    regex: /(?:^|\s)at\s+([\w./\\:-]+):(\d+):(\d+)/g,
    extract: (m) => ({ file: m[1], line: Number(m[2]), column: Number(m[3]) }),
  },
  // Pytest — "path/to/file.py:47: in test_name"
  {
    runner: "pytest",
    regex: /^(.+\.py):(\d+):\s*in\s+/gm,
    extract: (m) => ({ file: m[1], line: Number(m[2]) }),
  },
  // Go — "\tpath/to/file_test.go:47 +0x1a"
  {
    runner: "go",
    regex: /^\s+(.+_test\.go):(\d+)/gm,
    extract: (m) => ({ file: m[1], line: Number(m[2]) }),
  },
  // RSpec — "# ./spec/foo_spec.rb:47:in `block'"
  {
    runner: "rspec",
    regex: /#\s+(.+_spec\.rb):(\d+):/g,
    extract: (m) => ({ file: m[1], line: Number(m[2]) }),
  },
  // Generic "file.ext:line:column" appearing anywhere.
  {
    runner: "generic",
    regex: /(?:^|[\s(])([\w./\\-]+\.[a-zA-Z]{1,4}):(\d+)(?::(\d+))?/g,
    extract: (m) => ({
      file: m[1],
      line: Number(m[2]),
      column: m[3] ? Number(m[3]) : undefined,
    }),
  },
];

export function parseHits(lines: string[], workspaceRoot: string): TailHit[] {
  const seen = new Set<string>();
  const hits: TailHit[] = [];
  for (const line of lines) {
    for (const pat of PATTERNS) {
      pat.regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.regex.exec(line))) {
        const { file, line: ln, column } = pat.extract(m as unknown as RegExpMatchArray);
        if (!file || !ln) continue;
        if (file.startsWith("node:") || file.includes("node_modules")) continue;
        const abs = resolveAgainst(workspaceRoot, file);
        const key = `${abs}:${ln}:${column ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push({
          file: abs,
          line: ln,
          column,
          snippet: line.trim().slice(0, 200),
          runner: pat.runner,
        });
        if (hits.length >= 12) return hits;
      }
    }
  }
  return hits;
}

function resolveAgainst(root: string, filePath: string): string {
  if (/^[a-zA-Z]:[\\/]/.test(filePath) || filePath.startsWith("/")) return filePath;
  const normRoot = root.replace(/\\/g, "/").replace(/\/$/, "");
  const normFile = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  return `${normRoot}/${normFile}`;
}
