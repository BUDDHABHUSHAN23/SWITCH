import * as vscode from "vscode";
import { CmdTailFileContext, TailHit } from "./protocol";
import { isSensitivePath, redactSecrets } from "./contextFilter";

const MAX_FILES = 3;
const MAX_BYTES_PER_FILE = 8 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024;

export { isSensitivePath, redactSecrets };

export async function bundleContext(hits: TailHit[]): Promise<CmdTailFileContext[]> {
  const seen = new Set<string>();
  const out: CmdTailFileContext[] = [];
  let total = 0;
  for (const hit of hits) {
    if (out.length >= MAX_FILES) break;
    if (seen.has(hit.file)) continue;
    seen.add(hit.file);
    if (isSensitivePath(hit.file)) continue;
    try {
      const uri = vscode.Uri.file(hit.file);
      const raw = await vscode.workspace.fs.readFile(uri);
      let text = Buffer.from(raw).toString("utf8");
      const wasTruncated = text.length > MAX_BYTES_PER_FILE;
      if (wasTruncated) text = windowAroundLine(text, hit.line, MAX_BYTES_PER_FILE);
      text = redactSecrets(text);
      if (total + text.length > MAX_TOTAL_BYTES) break;
      total += text.length;
      out.push({ file: hit.file, contents: text, truncated: wasTruncated });
    } catch {
      // File unreadable — skip silently.
    }
  }
  return out;
}

function windowAroundLine(text: string, line: number, maxBytes: number): string {
  const lines = text.split(/\r?\n/);
  const target = Math.min(Math.max(1, line) - 1, lines.length - 1);
  let start = target;
  let end = target;
  let bytes = lines[target]?.length ?? 0;
  while (bytes < maxBytes && (start > 0 || end < lines.length - 1)) {
    if (start > 0) {
      start -= 1;
      bytes += lines[start].length + 1;
    }
    if (bytes >= maxBytes) break;
    if (end < lines.length - 1) {
      end += 1;
      bytes += lines[end].length + 1;
    }
  }
  const header = `// … lines ${start + 1}-${end + 1} of ${lines.length} …\n`;
  return header + lines.slice(start, end + 1).join("\n");
}
