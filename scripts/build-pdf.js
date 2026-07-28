#!/usr/bin/env node
/**
 * Converts ARCHITECTURE.md → docs/Mobile-VS-Architecture.html → docs/Mobile-VS-Architecture.pdf
 * via headless Chrome. Hand-rolled tiny markdown converter — no npm dependencies required.
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "ARCHITECTURE.md");
const OUT_HTML = path.join(ROOT, "docs", "Mobile-VS-Architecture.html");
const OUT_PDF = path.join(ROOT, "docs", "Mobile-VS-Architecture.pdf");
const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const md = fs.readFileSync(SRC, "utf8");
const html = wrap(mdToHtml(md));
fs.mkdirSync(path.dirname(OUT_HTML), { recursive: true });
fs.writeFileSync(OUT_HTML, html);
console.log(`wrote ${OUT_HTML}`);

execFileSync(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-pdf-header-footer",
    `--print-to-pdf=${OUT_PDF}`,
    "--print-to-pdf-no-header",
    `file:///${OUT_HTML.replace(/\\/g, "/")}`,
  ],
  { stdio: "inherit" },
);
console.log(`wrote ${OUT_PDF}`);

// ─── tiny markdown converter ────────────────────────────────────────────────
function escapeHtml(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function inline(s) {
  return s
    .replace(/`([^`]+)`/g, (_, c) => `<code>${escapeHtml(c)}</code>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}

function tableToHtml(block) {
  const rows = block.trim().split(/\n/).filter(Boolean);
  const header = rows[0]
    .split("|")
    .slice(1, -1)
    .map((c) => c.trim());
  const body = rows.slice(2).map((r) =>
    r
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim()),
  );
  return (
    `<table><thead><tr>${header.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead>` +
    `<tbody>${body
      .map(
        (row) =>
          `<tr>${row.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`,
      )
      .join("")}</tbody></table>`
  );
}

function listToHtml(block, tag) {
  const lines = block.split(/\n/);
  const items = [];
  let current = null;
  for (const line of lines) {
    const m = /^(\s*)(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (m) {
      if (current) items.push(current);
      current = m[2];
    } else if (current !== null) {
      current += "\n" + line.trim();
    }
  }
  if (current) items.push(current);
  return `<${tag}>${items.map((i) => `<li>${inline(i)}</li>`).join("")}</${tag}>`;
}

function mdToHtml(src) {
  const codeBlocks = [];
  let text = src.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    codeBlocks.push({ lang, code });
    return `\u0000CODE${codeBlocks.length - 1}\u0000`;
  });

  const tables = [];
  text = text.replace(
    /((?:\|[^\n]+\|\n)(?:\|[-:| ]+\|\n)(?:\|[^\n]+\|\n?)+)/g,
    (m) => {
      tables.push(m);
      return `\u0000TABLE${tables.length - 1}\u0000`;
    },
  );

  const blocks = text.split(/\n\s*\n/);
  return blocks
    .map((raw) => {
      const block = raw.trim();
      if (!block) return "";
      const codeMatch = /^\u0000CODE(\d+)\u0000$/.exec(block);
      if (codeMatch) {
        const cb = codeBlocks[Number(codeMatch[1])];
        return `<pre><code class="lang-${cb.lang}">${escapeHtml(cb.code)}</code></pre>`;
      }
      const tblMatch = /^\u0000TABLE(\d+)\u0000$/.exec(block);
      if (tblMatch) return tableToHtml(tables[Number(tblMatch[1])]);

      if (block.startsWith("### ")) return `<h3>${inline(block.slice(4))}</h3>`;
      if (block.startsWith("## ")) return `<h2>${inline(block.slice(3))}</h2>`;
      if (block.startsWith("# ")) return `<h1>${inline(block.slice(2))}</h1>`;
      if (/^---+$/.test(block)) return "<hr>";
      if (/^>\s/.test(block)) {
        const inner = block.replace(/^>\s?/gm, "").trim();
        return `<blockquote>${inline(inner)}</blockquote>`;
      }
      if (/^\s*[-*]\s/.test(block)) return listToHtml(block, "ul");
      if (/^\s*\d+\.\s/.test(block)) return listToHtml(block, "ol");
      return `<p>${inline(block)}</p>`;
    })
    .join("\n");
}

function wrap(body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Mobile VS — Architecture</title>
<style>
:root {
  color-scheme: light;
  --fg: #1a1a1a;
  --muted: #555;
  --accent: #4c5fe5;
  --rule: #dcdce6;
  --code-bg: #f5f5f7;
  --code-fg: #24292f;
  --table-head: #eef0fb;
}
@page {
  size: A4;
  margin: 20mm 18mm;
}
* { box-sizing: border-box; }
html, body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  color: var(--fg);
  line-height: 1.55;
  font-size: 10.5pt;
}
body {
  max-width: 175mm;
  margin: 0 auto;
  padding: 0;
}
h1, h2, h3 {
  color: var(--fg);
  font-weight: 700;
  line-height: 1.25;
  page-break-after: avoid;
}
h1 {
  font-size: 22pt;
  margin-top: 0;
  margin-bottom: 12pt;
  border-bottom: 2px solid var(--accent);
  padding-bottom: 6pt;
  page-break-before: always;
}
h1:first-of-type { page-break-before: avoid; }
h2 {
  font-size: 15pt;
  margin-top: 20pt;
  margin-bottom: 8pt;
  color: var(--accent);
}
h3 {
  font-size: 12pt;
  margin-top: 14pt;
  margin-bottom: 4pt;
}
p { margin: 6pt 0; }
blockquote {
  margin: 10pt 0;
  padding: 8pt 12pt;
  background: #f7f8ff;
  border-left: 3px solid var(--accent);
  color: var(--muted);
  font-style: italic;
  border-radius: 3px;
}
code {
  font-family: "SF Mono", "Consolas", "Menlo", monospace;
  font-size: 9pt;
  background: var(--code-bg);
  color: var(--code-fg);
  padding: 1px 4px;
  border-radius: 3px;
}
pre {
  font-family: "SF Mono", "Consolas", "Menlo", monospace;
  background: var(--code-bg);
  color: var(--code-fg);
  padding: 10pt 12pt;
  border-radius: 4px;
  overflow-x: auto;
  font-size: 8.5pt;
  line-height: 1.4;
  page-break-inside: avoid;
  border: 1px solid var(--rule);
}
pre code {
  background: transparent;
  color: inherit;
  padding: 0;
  font-size: inherit;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin: 10pt 0;
  font-size: 9pt;
  page-break-inside: avoid;
}
th, td {
  border: 1px solid var(--rule);
  padding: 5pt 7pt;
  text-align: left;
  vertical-align: top;
}
th {
  background: var(--table-head);
  font-weight: 600;
}
tr:nth-child(even) td { background: #fafafc; }
ul, ol { margin: 6pt 0 6pt 18pt; padding: 0; }
li { margin: 3pt 0; }
hr {
  border: none;
  border-top: 1px solid var(--rule);
  margin: 16pt 0;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.cover {
  page-break-after: always;
  text-align: center;
  padding-top: 60mm;
}
.cover .title {
  font-size: 32pt;
  font-weight: 800;
  letter-spacing: -0.5pt;
  margin-bottom: 8pt;
}
.cover .subtitle {
  font-size: 13pt;
  color: var(--muted);
  max-width: 130mm;
  margin: 0 auto 40pt;
  line-height: 1.4;
}
.cover .meta {
  font-size: 10pt;
  color: var(--muted);
  margin-top: 60pt;
}
.cover .badges {
  display: flex;
  justify-content: center;
  gap: 8pt;
  margin: 20pt 0;
  flex-wrap: wrap;
}
.cover .badge {
  padding: 4pt 10pt;
  border-radius: 12pt;
  background: #eef0fb;
  color: var(--accent);
  font-size: 9pt;
  font-weight: 600;
}
</style>
</head>
<body>
<div class="cover">
  <div class="title">Mobile VS</div>
  <div class="subtitle">Your phone as another screen in your VS Code setup — architecture, protocol, and roadmap.</div>
  <div class="badges">
    <span class="badge">v1 · Buzz when done</span>
    <span class="badge">v2 · Tap to run</span>
    <span class="badge">v2.5 · It reaches out</span>
    <span class="badge">v3 · Walk away from anything</span>
    <span class="badge">v4 · Debug loop collapses</span>
    <span class="badge">v5 · Personal ops dashboard</span>
  </div>
  <div class="meta">Architecture document · Rev 2</div>
</div>
${body}
</body>
</html>`;
}
