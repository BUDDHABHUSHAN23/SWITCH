import { PromptInputKind } from "./protocol";

export interface DetectedPrompt {
  prompt: string;
  suggestions: string[];
  inputKind: PromptInputKind;
}

interface Pattern {
  name: string;
  regex: RegExp;
  extract: (m: RegExpMatchArray, text: string) => DetectedPrompt | null;
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

// Ordered by specificity — first match wins.
const PATTERNS: Pattern[] = [
  {
    name: "yN",
    regex: /(.{0,140}\?)\s*\[y\/N\]\s*:?\s*$/i,
    extract: (m) => ({
      prompt: m[1].trim(),
      suggestions: ["y", "n"],
      inputKind: "buttons",
    }),
  },
  {
    name: "Yn",
    regex: /(.{0,140}\?)\s*\[Y\/n\]\s*:?\s*$/i,
    extract: (m) => ({
      prompt: m[1].trim(),
      suggestions: ["y", "n"],
      inputKind: "buttons",
    }),
  },
  {
    name: "yn-paren",
    regex: /(.{0,140}\?)\s*\(y\/n\)\s*:?\s*$/i,
    extract: (m) => ({
      prompt: m[1].trim(),
      suggestions: ["y", "n"],
      inputKind: "buttons",
    }),
  },
  {
    name: "continue",
    regex: /(continue\?|proceed\?|are you sure\??)\s*$/i,
    extract: (m) => ({
      prompt: m[1].trim(),
      suggestions: ["yes", "no"],
      inputKind: "buttons",
    }),
  },
  {
    name: "password",
    regex: /(password[^:\n]*):\s*$/i,
    extract: (m) => ({
      prompt: m[1].trim() + ":",
      suggestions: [],
      inputKind: "password",
    }),
  },
  {
    name: "overwrite",
    regex: /(overwrite\?|replace\?)\s*$/i,
    extract: (m) => ({
      prompt: m[1].trim(),
      suggestions: ["yes", "no"],
      inputKind: "buttons",
    }),
  },
];

export class PromptDetector {
  private buffer = "";
  private lastChunkAt = 0;
  private idleTimer: NodeJS.Timeout | undefined;
  private lastFiredHash = "";

  constructor(
    private readonly onPrompt: (p: DetectedPrompt) => void,
    private readonly quietMs = 2500,
  ) {}

  ingest(chunk: string): void {
    const cleaned = chunk.replace(ANSI, "");
    this.buffer = (this.buffer + cleaned).slice(-1024);
    this.lastChunkAt = Date.now();

    const immediate = this.matchPatterns(this.buffer);
    if (immediate) {
      this.fire(immediate);
      return;
    }

    // Debounced heuristic — the output stopped mid-line with a prompt-shaped
    // terminator (`?`, `>`, `:` with no newline). Give it a beat, then fire.
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (/[?:>]\s*$/.test(this.buffer) && !this.buffer.endsWith("\n")) {
      this.idleTimer = setTimeout(() => this.checkIdle(), this.quietMs);
    }
  }

  reset(): void {
    this.buffer = "";
    this.lastFiredHash = "";
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }

  private checkIdle(): void {
    if (Date.now() - this.lastChunkAt < this.quietMs) return;
    if (!/[?:>]\s*$/.test(this.buffer)) return;
    const lastLine = this.lastLine(this.buffer);
    if (!lastLine) return;
    this.fire({
      prompt: lastLine,
      suggestions: [],
      inputKind: lastLine.toLowerCase().includes("password") ? "password" : "text",
    });
  }

  private matchPatterns(text: string): DetectedPrompt | null {
    for (const p of PATTERNS) {
      const m = text.match(p.regex);
      if (m) {
        const d = p.extract(m, text);
        if (d) return d;
      }
    }
    return null;
  }

  private fire(prompt: DetectedPrompt): void {
    const hash = `${prompt.prompt}|${prompt.inputKind}`;
    if (hash === this.lastFiredHash) return;
    this.lastFiredHash = hash;
    this.onPrompt(prompt);
  }

  private lastLine(text: string): string {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    return lines[lines.length - 1]?.slice(-200) ?? "";
  }
}
