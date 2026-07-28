import * as vscode from "vscode";
import * as crypto from "crypto";
import * as path from "path";
import { WorkspaceInfoPayload } from "./protocol";
import { detectScripts, DetectedScripts } from "./scriptDetector";

export interface WorkspaceState {
  fingerprint: string;
  info: WorkspaceInfoPayload;
  resolveRun: (id: string) => string | null;
}

export async function snapshotWorkspace(): Promise<WorkspaceState | null> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return null;

  const root = folder.uri.fsPath;
  const git = await readGitState(folder);
  const detected: DetectedScripts = await detectScripts(folder);
  const fingerprint = makeFingerprint(root, git?.remote ?? null);

  return {
    fingerprint,
    info: {
      name: folder.name || path.basename(root),
      root,
      git: git ? { branch: git.branch, dirty: git.dirty } : null,
      scripts: detected.scripts,
    },
    resolveRun: detected.resolveRun,
  };
}

function makeFingerprint(root: string, remote: string | null): string {
  const h = crypto.createHash("sha256");
  h.update(root);
  if (remote) h.update("|" + remote);
  return h.digest("hex").slice(0, 32);
}

interface GitState {
  branch: string;
  dirty: number;
  remote: string | null;
}

async function readGitState(
  folder: vscode.WorkspaceFolder,
): Promise<GitState | null> {
  try {
    const gitExt = vscode.extensions.getExtension("vscode.git");
    if (!gitExt) return null;
    const api = (await gitExt.activate()).getAPI(1);
    const repo = api.repositories.find(
      (r: { rootUri: vscode.Uri }) => r.rootUri.fsPath === folder.uri.fsPath,
    );
    if (!repo) return null;
    const branch = repo.state.HEAD?.name ?? "detached";
    const dirty =
      (repo.state.workingTreeChanges?.length ?? 0) +
      (repo.state.indexChanges?.length ?? 0);
    const remote =
      repo.state.remotes?.[0]?.fetchUrl ??
      repo.state.remotes?.[0]?.pushUrl ??
      null;
    return { branch, dirty, remote };
  } catch {
    return null;
  }
}
