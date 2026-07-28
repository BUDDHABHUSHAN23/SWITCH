export const PROTOCOL_VERSION = 1;

export type MessageType =
  | "hello"
  | "hello:ack"
  | "pair:request"
  | "pair:complete"
  | "workspace:info"
  | "cmd:start"
  | "cmd:end"
  | "cmd:tail"
  | "cmd:run"
  | "cmd:cancel"
  | "activity:update"
  | "widget:snapshot"
  | "prompt:detected"
  | "prompt:response"
  | "nav:goto"
  | "ai:fix-request"
  | "ai:fix-diff"
  | "edit:apply"
  | "edit:applied"
  | "session:switch"
  | "workspace:list"
  | "term:attach"
  | "term:detach"
  | "term:data"
  | "push:notify"
  | "ping"
  | "pong"
  | "error";

export interface Envelope<T = unknown> {
  v: 1;
  id: string;
  type: MessageType;
  ts: number;
  src: "ext" | "app" | "relay";
  payload: T;
}

export interface HelloPayload {
  deviceToken: string;
  fingerprint?: string;
  sinceCursor?: number;
  clientVersion: string;
}

export interface HelloAckPayload {
  sessionId: string;
  peer: { kind: "ext" | "app"; online: boolean; label: string } | null;
  serverCursor: number;
}

export interface PairCompletePayload {
  deviceToken: string;
  peer: { kind: "ext" | "app"; label: string };
}

export interface WorkspaceInfoPayload {
  name: string;
  root: string;
  git: { branch: string; dirty: number } | null;
  scripts: Array<{
    id: string;
    label: string;
    source: "npm" | "make" | "just" | "user";
  }>;
}

export interface CmdStartPayload {
  terminalId: string;
  terminalName: string;
  commandLine: string;
  startedAt: number;
}

export interface CmdEndPayload {
  terminalId: string;
  commandLine: string;
  exitCode: number | null;
  startedAt: number;
  endedAt: number;
}

export interface TailHit {
  file: string;
  line: number;
  column?: number;
  snippet: string;
  runner: string;
}

export interface CmdTailFileContext {
  file: string;
  contents: string;
  truncated: boolean;
}

export interface CmdTailPayload {
  terminalId: string;
  lines: string[];
  hits?: TailHit[];
  context?: CmdTailFileContext[];
}

export interface NavGotoPayload {
  file: string;
  line: number;
  column?: number;
}

export interface CmdRunPayload {
  scriptId?: string;
  raw?: string;
  terminalId?: string;
}

export interface CmdCancelPayload {
  terminalId: string;
}

export interface PushNotifyPayload {
  title: string;
  body: string;
  data: Record<string, string>;
}

export type WorkspaceStatus = "idle" | "running" | "passing" | "failing";

export interface WidgetSnapshotPayload {
  workspaceName: string;
  status: WorkspaceStatus;
  lastCommand: string | null;
  lastExitCode: number | null;
  lastEndedAt: number | null;
  runningCommand: string | null;
  runningSince: number | null;
  updatedAt: number;
}

export type PromptInputKind = "buttons" | "text" | "password";

export interface PromptDetectedPayload {
  promptId: string;
  terminalId: string;
  prompt: string;
  suggestions: string[];
  inputKind: PromptInputKind;
  detectedAt: number;
}

export interface PromptResponsePayload {
  promptId: string;
  terminalId: string;
  answer: string;
}

export type ActivityPhase = "start" | "progress" | "end";

export interface ActivityUpdatePayload {
  activityId: string;
  phase: ActivityPhase;
  terminalId: string;
  commandLine: string;
  startedAt: number;
  elapsedMs: number;
  exitCode?: number | null;
  progressHint?: number;
}

export interface ErrorPayload {
  code: string;
  message: string;
  retriable: boolean;
}

export interface AiFixRequestPayload {
  requestId: string;
  terminalId: string;
  commandLine: string;
  tail: string[];
  hits: TailHit[];
  fileContext: Array<{ file: string; contents: string }>;
}

export interface AiFixChange {
  file: string;
  unifiedDiff: string;
}

export interface AiFixDiffPayload {
  requestId: string;
  summary: string;
  changes: AiFixChange[];
}

export interface EditApplyPayload {
  requestId: string;
  changes: AiFixChange[];
}

export interface EditAppliedPayload {
  requestId: string;
  accepted: boolean;
  filesTouched: string[];
}
