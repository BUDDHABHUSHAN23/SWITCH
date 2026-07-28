import * as vscode from "vscode";
import { RelayClient } from "./relayClient";
import { DeviceStore } from "./deviceStore";
import { runPairFlow } from "./pairing";
import { snapshotWorkspace, WorkspaceState } from "./workspace";
import { TailBuffer } from "./tailBuffer";
import { AmbientEmitter } from "./ambientEmitter";
import { PromptDetector } from "./promptDetector";
import { parseHits } from "./hitParser";
import { bundleContext } from "./contextBundler";
import { StatusBar } from "./statusBar";
import { getSwitchConfig } from "./config";
import { ulid } from "ulid";
import {
  CmdEndPayload,
  CmdRunPayload,
  CmdStartPayload,
  CmdTailPayload,
  EditApplyPayload,
  EditAppliedPayload,
  Envelope,
  HelloPayload,
  NavGotoPayload,
  PromptDetectedPayload,
  PromptResponsePayload,
  PushNotifyPayload,
} from "./protocol";

const CLIENT_VERSION = "ext@0.1.0";

let relay: RelayClient | undefined;
let deviceStore: DeviceStore;
let workspace: WorkspaceState | null = null;
let output: vscode.OutputChannel;
let ambient: AmbientEmitter;
let statusBar: StatusBar;
const tails = new Map<string, TailBuffer>();
const prompts = new Map<string, PromptDetector>();
const openPrompts = new Map<string, { terminalId: string }>();

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel("Switch");
  context.subscriptions.push(output);
  deviceStore = new DeviceStore(context);
  await deviceStore.migrateFromLegacyKeys(output);

  statusBar = new StatusBar();
  context.subscriptions.push({ dispose: () => statusBar.dispose() });

  workspace = await snapshotWorkspace();
  if (workspace) {
    output.appendLine(`[workspace] ${workspace.info.name} (${workspace.fingerprint})`);
    statusBar.update({ workspace: workspace.info.name });
  }
  statusBar.update({ pairedDevices: deviceStore.getDevices().length });

  relay = new RelayClient(
    output,
    {
      onConnecting: () => statusBar.update({ connection: "connecting" }),
      onOpen: () => {
        statusBar.update({ connection: "connected" });
        if (workspace) relay?.send("workspace:info", workspace.info);
      },
      onMessage: (env) => handleRelayMessage(env),
      onClose: () => {
        statusBar.update({ connection: "disconnected", runningCommand: null });
        output.appendLine("[relay] disconnected");
      },
      onError: (err) => output.appendLine(`[relay] ${err.code}: ${err.message}`),
    },
    () => buildHello(),
  );

  ambient = new AmbientEmitter({
    send: (type, payload) => relay?.send(type, payload),
  });
  if (workspace) ambient.setWorkspaceName(workspace.info.name);
  context.subscriptions.push({ dispose: () => ambient.dispose() });

  const token = await deviceStore.getToken();
  if (token) relay.connect();

  context.subscriptions.push(
    { dispose: () => relay?.dispose() },
    vscode.window.onDidStartTerminalShellExecution((e) => onCmdStart(e)),
    vscode.window.onDidEndTerminalShellExecution((e) => onCmdEnd(e)),
    vscode.workspace.onDidChangeWorkspaceFolders(() => refreshWorkspace()),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const p = doc.uri.fsPath;
      if (p.endsWith("package.json") ||
          p.endsWith("Makefile") ||
          p.endsWith("switch.json") ||
          p.endsWith("mobile-vs.json")) {
        refreshWorkspace();
      }
    }),
    ...registerDualCommand("pairDevice", async () => {
      await runPairFlow(deviceStore, output);
      relay?.reconnect();
    }),
    ...registerDualCommand("showStatus", () => {
      const state = relay?.state ?? "disconnected";
      const ws = workspace?.info.name ?? "no workspace";
      vscode.window.showInformationMessage(`Switch: ${state} · ${ws}`);
    }),
    ...registerDualCommand("manageDevices", () => manageDevices()),
    ...registerDualCommand("refreshScripts", () => refreshWorkspace()),
  );
}

function registerDualCommand(
  name: string,
  handler: (...args: unknown[]) => unknown,
): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand(`switch.${name}`, handler),
    vscode.commands.registerCommand(`mobileVs.${name}`, handler),
  ];
}

export function deactivate(): void {
  relay?.dispose();
  relay = undefined;
}

async function buildHello(): Promise<HelloPayload | null> {
  const token = await deviceStore.getToken();
  if (!token) return null;
  return {
    deviceToken: token,
    fingerprint: workspace?.fingerprint,
    clientVersion: CLIENT_VERSION,
  };
}

async function refreshWorkspace(): Promise<void> {
  workspace = await snapshotWorkspace();
  if (workspace) {
    relay?.send("workspace:info", workspace.info);
    ambient?.setWorkspaceName(workspace.info.name);
  }
}

function tailFor(terminalId: string): TailBuffer {
  let t = tails.get(terminalId);
  if (!t) {
    const limit = getSwitchConfig<number>("tailLines", 40);
    t = new TailBuffer(limit);
    tails.set(terminalId, t);
  }
  return t;
}

function promptFor(terminal: vscode.Terminal): PromptDetector {
  const terminalId = terminalIdOf(terminal);
  let p = prompts.get(terminalId);
  if (!p) {
    p = new PromptDetector((detected) => {
      const promptId = ulid();
      openPrompts.set(promptId, { terminalId });
      const payload: PromptDetectedPayload = {
        promptId,
        terminalId,
        prompt: detected.prompt,
        suggestions: detected.suggestions,
        inputKind: detected.inputKind,
        detectedAt: Date.now(),
      };
      relay?.send("prompt:detected", payload);
      const push: PushNotifyPayload = {
        title: `${terminal.name} needs input`,
        body: detected.prompt.slice(0, 140),
        data: { promptId, terminalId, kind: "prompt" },
      };
      relay?.send("push:notify", push);
      output.appendLine(`[prompt] ${terminal.name}: ${detected.prompt}`);
    });
    prompts.set(terminalId, p);
  }
  return p;
}

function terminalIdOf(terminal: vscode.Terminal): string {
  const anyT = terminal as unknown as { _id?: string; processId?: Promise<number> };
  return anyT._id ?? terminal.name;
}

function onCmdStart(e: vscode.TerminalShellExecutionStartEvent): void {
  const terminalId = terminalIdOf(e.terminal);
  tailFor(terminalId).reset();
  promptFor(e.terminal).reset();
  const startedAt = Date.now();
  const commandLine = e.execution.commandLine.value;
  const payload: CmdStartPayload = {
    terminalId,
    terminalName: e.terminal.name,
    commandLine,
    startedAt,
  };
  relay?.send("cmd:start", payload);
  ambient.onCommandStart(terminalId, commandLine, startedAt);
  statusBar.update({ runningCommand: commandLine });
  streamToTail(e.execution, e.terminal, terminalId);
}

async function streamToTail(
  execution: vscode.TerminalShellExecution,
  terminal: vscode.Terminal,
  terminalId: string,
): Promise<void> {
  const detector = promptFor(terminal);
  try {
    const stream = execution.read();
    for await (const chunk of stream) {
      tailFor(terminalId).ingest(chunk);
      detector.ingest(chunk);
    }
  } catch {
    /* stream ended */
  }
}

function onCmdEnd(e: vscode.TerminalShellExecutionEndEvent): void {
  const terminalId = terminalIdOf(e.terminal);
  const endedAt = Date.now();
  const exitCode = e.exitCode ?? null;
  const commandLine = e.execution.commandLine.value;

  const endPayload: CmdEndPayload = {
    terminalId,
    commandLine,
    exitCode,
    startedAt: endedAt,
    endedAt,
  };
  relay?.send("cmd:end", endPayload);
  ambient.onCommandEnd(terminalId, exitCode, endedAt);
  statusBar.update({ runningCommand: null });
  for (const [id, meta] of openPrompts) {
    if (meta.terminalId === terminalId) openPrompts.delete(id);
  }
  prompts.get(terminalId)?.reset();

  const failed = (exitCode ?? 0) !== 0;
  if (failed) {
    const lines = tailFor(terminalId).snapshot();
    const hits = workspace ? parseHits(lines, workspace.info.root) : [];
    void sendTailWithContext(terminalId, lines, hits);
  }

  const policy = getSwitchConfig<string>("notifyOnExitCode", "always");
  const shouldNotify =
    policy === "always" || (policy === "failure" && failed);
  if (shouldNotify) {
    const push: PushNotifyPayload = {
      title: failed ? "Command failed" : "Command finished",
      body: `${commandLine} · exit ${exitCode ?? "?"}`,
      data: {
        terminalId,
        exitCode: String(exitCode ?? ""),
        commandLine,
      },
    };
    relay?.send("push:notify", push);
  }
}

async function handleRelayMessage(env: Envelope): Promise<void> {
  switch (env.type) {
    case "hello:ack":
      output.appendLine("[relay] session ready");
      break;
    case "pair:complete": {
      const p = env.payload as { deviceToken: string; peer: { kind: string; label: string } };
      await deviceStore.setToken(p.deviceToken);
      await deviceStore.addDevice({
        id: p.peer.label,
        label: p.peer.label,
        pairedAt: Date.now(),
      });
      statusBar.update({ pairedDevices: deviceStore.getDevices().length });
      break;
    }
    case "cmd:run":
      await handleCmdRun(env.payload as CmdRunPayload);
      break;
    case "cmd:cancel":
      await handleCmdCancel(env.payload as { terminalId: string });
      break;
    case "prompt:response":
      await handlePromptResponse(env.payload as PromptResponsePayload);
      break;
    case "nav:goto":
      await handleNavGoto(env.payload as NavGotoPayload);
      break;
    case "edit:apply":
      await handleEditApply(env.payload as EditApplyPayload);
      break;
    case "ping":
      relay?.send("pong", env.payload);
      break;
    case "error":
      output.appendLine(`[relay:error] ${JSON.stringify(env.payload)}`);
      break;
  }
}

async function handleCmdRun(payload: CmdRunPayload): Promise<void> {
  const allowRaw = getSwitchConfig<boolean>("allowRawCommands", false);
  let runString: string | null = null;
  if (payload.scriptId && workspace) {
    runString = workspace.resolveRun(payload.scriptId);
    if (!runString) {
      relay?.send("error", {
        code: "run.script_not_found",
        message: `no script for id ${payload.scriptId}`,
        retriable: false,
      });
      return;
    }
  } else if (payload.raw) {
    if (!allowRaw) {
      relay?.send("error", {
        code: "run.raw_disabled",
        message: "raw commands are disabled — enable switch.allowRawCommands",
        retriable: false,
      });
      return;
    }
    runString = payload.raw;
  }
  if (!runString) return;

  const terminal =
    findTerminalById(payload.terminalId) ??
    vscode.window.createTerminal({ name: "Switch" });
  terminal.show(true);
  terminal.sendText(runString, true);
}

async function handleCmdCancel(payload: { terminalId: string }): Promise<void> {
  const terminal = findTerminalById(payload.terminalId);
  if (!terminal) return;
  terminal.sendText("\x03", false);
}

async function sendTailWithContext(
  terminalId: string,
  lines: string[],
  hits: import("./protocol").TailHit[],
): Promise<void> {
  const context = hits.length ? await bundleContext(hits) : [];
  const payload: CmdTailPayload = {
    terminalId,
    lines,
    hits: hits.length ? hits : undefined,
    context: context.length ? context : undefined,
  };
  relay?.send("cmd:tail", payload);
}

async function handleNavGoto(payload: NavGotoPayload): Promise<void> {
  try {
    const uri = vscode.Uri.file(payload.file);
    const doc = await vscode.workspace.openTextDocument(uri);
    const line = Math.max(0, payload.line - 1);
    const col = Math.max(0, (payload.column ?? 1) - 1);
    const pos = new vscode.Position(line, col);
    await vscode.window.showTextDocument(doc, {
      selection: new vscode.Range(pos, pos),
      preserveFocus: false,
    });
    output.appendLine(`[nav] ${payload.file}:${payload.line}`);
  } catch (err) {
    output.appendLine(`[nav] failed: ${(err as Error).message}`);
  }
}

async function handleEditApply(payload: EditApplyPayload): Promise<void> {
  const filesTouched: string[] = [];
  try {
    for (const change of payload.changes) {
      const uri = vscode.Uri.file(change.file);
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc, { preview: false });

      const preview = await previewUnifiedDiff(doc, change.unifiedDiff);
      if (!preview) {
        output.appendLine(`[edit] hunks don't match ${change.file} — skipping`);
        continue;
      }

      const choice = await vscode.window.showInformationMessage(
        `Switch wants to edit ${vscode.workspace.asRelativePath(uri)} (${preview.changedLines} lines).`,
        { modal: true, detail: preview.preview },
        "Apply",
        "Reject",
      );
      if (choice !== "Apply") {
        output.appendLine(`[edit] user rejected edit for ${change.file}`);
        continue;
      }
      const ok = await vscode.workspace.applyEdit(preview.edit);
      if (ok) {
        await doc.save();
        filesTouched.push(change.file);
      }
    }
    const reply: EditAppliedPayload = {
      requestId: payload.requestId,
      accepted: filesTouched.length > 0,
      filesTouched,
    };
    relay?.send("edit:applied", reply);
  } catch (err) {
    output.appendLine(`[edit] apply failed: ${(err as Error).message}`);
    relay?.send("edit:applied", {
      requestId: payload.requestId,
      accepted: false,
      filesTouched,
    });
  }
}

interface DiffPreview {
  edit: vscode.WorkspaceEdit;
  changedLines: number;
  preview: string;
}

async function previewUnifiedDiff(
  doc: vscode.TextDocument,
  unifiedDiff: string,
): Promise<DiffPreview | null> {
  const edit = new vscode.WorkspaceEdit();
  const hunks = extractHunks(unifiedDiff);
  if (hunks.length === 0) return null;
  let changedLines = 0;
  const previewParts: string[] = [];
  for (const h of hunks) {
    const start = new vscode.Position(h.oldStart - 1, 0);
    const oldLines = h.old.join("\n");
    const endLine = h.oldStart - 1 + Math.max(0, h.old.length - 1);
    const endChar = doc.lineAt(Math.min(endLine, doc.lineCount - 1)).text.length;
    const range = new vscode.Range(start, new vscode.Position(endLine, endChar));
    const currentText = doc.getText(range);
    if (currentText.trim() !== oldLines.trim()) return null;
    edit.replace(doc.uri, range, h.new.join("\n"));
    changedLines += Math.max(h.old.length, h.new.length);
    previewParts.push(
      `@@ line ${h.oldStart}\n` +
        h.old.map((l) => `- ${l}`).join("\n") +
        "\n" +
        h.new.map((l) => `+ ${l}`).join("\n"),
    );
  }
  return {
    edit,
    changedLines,
    preview: previewParts.join("\n\n").slice(0, 900),
  };
}

interface Hunk {
  oldStart: number;
  newStart: number;
  old: string[];
  new: string[];
}

function extractHunks(diff: string): Hunk[] {
  const lines = diff.split(/\r?\n/);
  const out: Hunk[] = [];
  let cur: Hunk | null = null;
  const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
  for (const line of lines) {
    const m = header.exec(line);
    if (m) {
      if (cur) out.push(cur);
      cur = { oldStart: Number(m[1]), newStart: Number(m[2]), old: [], new: [] };
      continue;
    }
    if (!cur) continue;
    if (line.startsWith("-")) cur.old.push(line.slice(1));
    else if (line.startsWith("+")) cur.new.push(line.slice(1));
    else if (line.startsWith(" ")) {
      cur.old.push(line.slice(1));
      cur.new.push(line.slice(1));
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function handlePromptResponse(payload: PromptResponsePayload): Promise<void> {
  const open = openPrompts.get(payload.promptId);
  if (!open) {
    output.appendLine(`[prompt] unknown promptId ${payload.promptId}`);
    return;
  }
  const terminal = findTerminalById(open.terminalId);
  if (!terminal) return;
  terminal.sendText(payload.answer, true);
  openPrompts.delete(payload.promptId);
  const detector = prompts.get(open.terminalId);
  detector?.reset();
  output.appendLine(`[prompt] answered ${payload.promptId} = ${payload.answer}`);
}

function findTerminalById(terminalId?: string): vscode.Terminal | undefined {
  if (!terminalId) return undefined;
  return vscode.window.terminals.find((t) => terminalIdOf(t) === terminalId);
}

async function manageDevices(): Promise<void> {
  const devices = deviceStore.getDevices();
  if (devices.length === 0) {
    vscode.window.showInformationMessage("Switch: no paired devices yet.");
    return;
  }
  const pick = await vscode.window.showQuickPick(
    devices.map((d) => ({
      label: d.label,
      description: new Date(d.pairedAt).toLocaleString(),
      id: d.id,
    })),
    { placeHolder: "Select a device to unpair" },
  );
  if (!pick) return;
  await deviceStore.removeDevice(pick.id);
  vscode.window.showInformationMessage(`Switch: unpaired ${pick.label}.`);
}
