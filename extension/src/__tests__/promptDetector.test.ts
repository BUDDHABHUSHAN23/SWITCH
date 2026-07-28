import { PromptDetector, DetectedPrompt } from "../promptDetector";

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function collect(chunks: string[], quietMs = 50): Promise<DetectedPrompt[]> {
  return new Promise((resolve) => {
    const hits: DetectedPrompt[] = [];
    const det = new PromptDetector((p) => hits.push(p), quietMs);
    for (const c of chunks) det.ingest(c);
    setTimeout(() => resolve(hits), quietMs + 30);
  });
}

async function main(): Promise<void> {
  // 1. npm-style [y/N]
  {
    const hits = await collect(["? Do you want to proceed? [y/N] "]);
    assert(hits.length === 1, "yN not detected");
    assert(hits[0].inputKind === "buttons", "yN kind wrong");
    assert(hits[0].suggestions.join(",") === "y,n", "yN suggestions wrong");
  }
  // 2. Password prompt
  {
    const hits = await collect(["Please enter your Password: "]);
    assert(hits.length === 1, "password not detected");
    assert(hits[0].inputKind === "password", "password kind wrong");
  }
  // 3. Continue?
  {
    const hits = await collect(["Really? Continue? "]);
    assert(hits.length === 1, "continue not detected");
    assert(hits[0].inputKind === "buttons", "continue kind wrong");
  }
  // 4. Debounced idle fallback — output ends with "?" but no explicit pattern
  {
    const hits = await collect([">>> Are you ready ? "], 100);
    assert(hits.length === 1, "idle fallback did not fire");
    assert(hits[0].inputKind === "text", "idle kind wrong");
  }
  // 5. No prompt in normal output
  {
    const hits = await collect(["Compiled successfully.\nNo issues found.\n"]);
    assert(hits.length === 0, "false positive on normal output");
  }
  // 6. Dedup: same prompt across two chunks fires once
  {
    const hits = await collect(["Overwrite existing file", "?"]);
    assert(hits.length === 1, `dedup failed: got ${hits.length}`);
  }
  // 7. reset() clears the dedup guard
  {
    const det = new PromptDetector(() => { /* no-op */ }, 50);
    det.ingest("Continue? ");
    det.reset();
    const hits: DetectedPrompt[] = [];
    const det2 = new PromptDetector((p) => hits.push(p), 50);
    det2.ingest("Continue? ");
    await new Promise((r) => setTimeout(r, 80));
    assert(hits.length === 1, "post-reset ingest did not fire");
  }
  console.log("promptDetector tests passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
