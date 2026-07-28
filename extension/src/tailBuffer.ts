const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

export class TailBuffer {
  private lines: string[] = [];
  private partial = "";

  constructor(private readonly limit: number) {}

  ingest(chunk: string): void {
    const cleaned = chunk.replace(ANSI, "");
    const combined = this.partial + cleaned;
    const parts = combined.split(/\r?\n/);
    this.partial = parts.pop() ?? "";
    for (const line of parts) this.push(line);
  }

  snapshot(): string[] {
    const out = [...this.lines];
    if (this.partial) out.push(this.partial);
    return out;
  }

  reset(): void {
    this.lines = [];
    this.partial = "";
  }

  private push(line: string): void {
    this.lines.push(line);
    if (this.lines.length > this.limit) {
      this.lines.splice(0, this.lines.length - this.limit);
    }
  }
}
