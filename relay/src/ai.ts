export interface AiFixRequest {
  requestId: string;
  terminalId: string;
  commandLine: string;
  tail: string[];
  hits: Array<{
    file: string;
    line: number;
    column?: number;
    snippet: string;
    runner: string;
  }>;
  fileContext: Array<{ file: string; contents: string }>;
}

export interface AiFixChange {
  file: string;
  unifiedDiff: string;
}

export interface AiFixResponse {
  requestId: string;
  summary: string;
  changes: AiFixChange[];
}

export interface AiProvider {
  fix(req: AiFixRequest): Promise<AiFixResponse>;
}

export class MockAiProvider implements AiProvider {
  async fix(req: AiFixRequest): Promise<AiFixResponse> {
    // Deterministic placeholder — enough to prove the pipeline while a real
    // provider is being wired in.
    const first = req.hits[0];
    if (!first) {
      return {
        requestId: req.requestId,
        summary:
          "Couldn't extract a failing location from the output. Real provider needed for freeform diagnosis.",
        changes: [],
      };
    }
    const inferred = inferFix(req, first);
    return {
      requestId: req.requestId,
      summary: inferred.summary,
      changes: [
        {
          file: first.file,
          unifiedDiff: buildStubHunk(first.line, inferred.oldLine, inferred.newLine),
        },
      ],
    };
  }
}

function inferFix(
  req: AiFixRequest,
  hit: { file: string; line: number; snippet: string },
): { summary: string; oldLine: string; newLine: string } {
  const tailText = req.tail.join("\n");
  if (/is not a function|undefined is not/.test(tailText)) {
    return {
      summary: "The call target looks undefined — try guarding or importing the symbol.",
      oldLine: hit.snippet,
      newLine: `// TODO: verify import / definition\n${hit.snippet}`,
    };
  }
  if (/ReferenceError/.test(tailText)) {
    return {
      summary: "ReferenceError — a name isn't in scope. Suggested import placeholder.",
      oldLine: hit.snippet,
      newLine: `// import { ??? } from \"./…\";\n${hit.snippet}`,
    };
  }
  if (/timeout|timed out/i.test(tailText)) {
    return {
      summary: "Test timed out — bump the timeout or await a missing promise.",
      oldLine: hit.snippet,
      newLine: `${hit.snippet} // consider adding await / longer timeout`,
    };
  }
  return {
    summary: "Placeholder diff — swap MockAiProvider for a real one to get real suggestions.",
    oldLine: hit.snippet,
    newLine: `${hit.snippet} // reviewed by Mobile VS`,
  };
}

function buildStubHunk(line: number, oldLine: string, newLine: string): string {
  const start = Math.max(1, line);
  const newLines = newLine.split("\n");
  return [
    `@@ -${start},1 +${start},${newLines.length} @@`,
    `-${oldLine}`,
    ...newLines.map((l) => `+${l}`),
  ].join("\n");
}

export class AnthropicAiProvider implements AiProvider {
  constructor(
    private readonly apiKey: string,
    private readonly model = "claude-sonnet-5",
  ) {}

  async fix(req: AiFixRequest): Promise<AiFixResponse> {
    const prompt = buildPrompt(req);
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 2000,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`anthropic ${res.status}: ${await res.text()}`);
    const body = (await res.json()) as { content: Array<{ text: string }> };
    const text = body.content?.[0]?.text ?? "";
    return parseModelResponse(req.requestId, text);
  }
}

function buildPrompt(req: AiFixRequest): string {
  const context = req.fileContext
    .map((f) => `### ${f.file}\n\`\`\`\n${f.contents}\n\`\`\``)
    .join("\n\n");
  const hits = req.hits
    .map((h) => `- ${h.file}:${h.line} — ${h.snippet}`)
    .join("\n");
  return [
    "A shell command failed. Suggest a minimal code fix.",
    "",
    `Command: ${req.commandLine}`,
    "",
    "Output tail:",
    "```",
    req.tail.slice(-30).join("\n"),
    "```",
    "",
    hits ? `Failure locations:\n${hits}\n` : "",
    context ? `File context:\n${context}\n` : "",
    "Respond in this exact format:",
    "SUMMARY: <one-sentence summary>",
    "DIFF: <unified-diff for one or more files, with --- and +++ headers>",
  ].join("\n");
}

function parseModelResponse(requestId: string, text: string): AiFixResponse {
  const sumMatch = /SUMMARY:\s*(.+)/.exec(text);
  const summary = sumMatch ? sumMatch[1].trim() : "(no summary)";
  const diffStart = text.indexOf("DIFF:");
  const diffText = diffStart >= 0 ? text.slice(diffStart + 5).trim() : "";
  const changes = splitDiffByFile(diffText);
  return { requestId, summary, changes };
}

function splitDiffByFile(diff: string): AiFixChange[] {
  const out: AiFixChange[] = [];
  const chunks = diff.split(/^---\s+/m).filter(Boolean);
  for (const chunk of chunks) {
    const lines = chunk.split(/\r?\n/);
    const file = lines[0].trim().replace(/^a\//, "");
    const rest = lines.slice(1).join("\n");
    // Drop the "+++ …" header if present.
    const cleaned = rest.replace(/^\+\+\+[^\n]*\n?/m, "");
    out.push({ file, unifiedDiff: cleaned });
  }
  return out;
}
