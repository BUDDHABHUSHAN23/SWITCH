import * as vscode from "vscode";
import * as path from "path";
import { WorkspaceInfoPayload } from "./protocol";

type Script = WorkspaceInfoPayload["scripts"][number];

export interface DetectedScripts {
  scripts: Script[];
  resolveRun: (id: string) => string | null;
}

export async function detectScripts(
  folder: vscode.WorkspaceFolder,
): Promise<DetectedScripts> {
  const resolvers: Record<string, string> = {};
  const scripts: Script[] = [];

  for (const [name, run] of await readNpmScripts(folder)) {
    const id = `npm:${name}`;
    scripts.push({ id, label: name, source: "npm" });
    resolvers[id] = run;
  }

  for (const target of await readMakeTargets(folder)) {
    const id = `make:${target}`;
    scripts.push({ id, label: target, source: "make" });
    resolvers[id] = `make ${target}`;
  }

  for (const [name, run] of await readUserCommands(folder)) {
    const id = `user:${name}`;
    scripts.push({ id, label: name, source: "user" });
    resolvers[id] = run;
  }

  return {
    scripts,
    resolveRun: (id) => resolvers[id] ?? null,
  };
}

async function readNpmScripts(
  folder: vscode.WorkspaceFolder,
): Promise<Array<[string, string]>> {
  try {
    const uri = vscode.Uri.file(path.join(folder.uri.fsPath, "package.json"));
    const bytes = await vscode.workspace.fs.readFile(uri);
    const json = JSON.parse(Buffer.from(bytes).toString("utf8"));
    const scripts = json.scripts;
    if (!scripts || typeof scripts !== "object") return [];
    return Object.entries(scripts)
      .filter(([, v]) => typeof v === "string")
      .map(([k]) => [k, `npm run ${k}`] as [string, string]);
  } catch {
    return [];
  }
}

async function readMakeTargets(
  folder: vscode.WorkspaceFolder,
): Promise<string[]> {
  try {
    const uri = vscode.Uri.file(path.join(folder.uri.fsPath, "Makefile"));
    const bytes = await vscode.workspace.fs.readFile(uri);
    const text = Buffer.from(bytes).toString("utf8");
    const targets = new Set<string>();
    for (const line of text.split(/\r?\n/)) {
      const m = /^([A-Za-z0-9_.-]+)\s*:(?!=)/.exec(line);
      if (m && !m[1].startsWith(".")) targets.add(m[1]);
    }
    return [...targets];
  } catch {
    return [];
  }
}

async function readUserCommands(
  folder: vscode.WorkspaceFolder,
): Promise<Array<[string, string]>> {
  // Prefer .vscode/switch.json; fall back to the legacy .vscode/mobile-vs.json.
  const candidates = ["switch.json", "mobile-vs.json"];
  for (const name of candidates) {
    try {
      const uri = vscode.Uri.file(
        path.join(folder.uri.fsPath, ".vscode", name),
      );
      const bytes = await vscode.workspace.fs.readFile(uri);
      const json = JSON.parse(Buffer.from(bytes).toString("utf8"));
      const arr = json.commands;
      if (!Array.isArray(arr)) return [];
      return arr
        .filter(
          (c) =>
            c && typeof c.label === "string" && typeof c.run === "string",
        )
        .map((c) => [c.id ?? c.label, c.run] as [string, string]);
    } catch {
      /* try next candidate */
    }
  }
  return [];
}
