import { ulid } from "ulid";
import {
  ActivityUpdatePayload,
  WidgetSnapshotPayload,
  WorkspaceStatus,
} from "./protocol";

export interface EmitterSink {
  send<T>(type: "widget:snapshot" | "activity:update", payload: T): void;
}

interface RunningActivity {
  activityId: string;
  terminalId: string;
  commandLine: string;
  startedAt: number;
  timer: NodeJS.Timeout;
}

const PROGRESS_INTERVAL_MS = 10_000;

export class AmbientEmitter {
  private workspaceName = "workspace";
  private lastCommand: string | null = null;
  private lastExitCode: number | null = null;
  private lastEndedAt: number | null = null;
  private running = new Map<string, RunningActivity>();

  constructor(private readonly sink: EmitterSink) {}

  setWorkspaceName(name: string): void {
    this.workspaceName = name;
    this.emitSnapshot();
  }

  onCommandStart(terminalId: string, commandLine: string, startedAt: number): void {
    this.stopRunning(terminalId);
    const activityId = ulid();
    const activity: RunningActivity = {
      activityId,
      terminalId,
      commandLine,
      startedAt,
      timer: setInterval(() => this.emitProgress(activityId), PROGRESS_INTERVAL_MS),
    };
    this.running.set(terminalId, activity);
    this.emitActivity(activity, "start");
    this.emitSnapshot();
  }

  onCommandEnd(terminalId: string, exitCode: number | null, endedAt: number): void {
    const activity = this.running.get(terminalId);
    this.lastCommand = activity?.commandLine ?? this.lastCommand;
    this.lastExitCode = exitCode;
    this.lastEndedAt = endedAt;
    if (activity) {
      clearInterval(activity.timer);
      this.emitActivity(activity, "end", exitCode);
      this.running.delete(terminalId);
    }
    this.emitSnapshot();
  }

  dispose(): void {
    for (const a of this.running.values()) clearInterval(a.timer);
    this.running.clear();
  }

  private emitProgress(activityId: string): void {
    const activity = [...this.running.values()].find((a) => a.activityId === activityId);
    if (!activity) return;
    this.emitActivity(activity, "progress");
  }

  private emitActivity(
    activity: RunningActivity,
    phase: "start" | "progress" | "end",
    exitCode: number | null = null,
  ): void {
    const payload: ActivityUpdatePayload = {
      activityId: activity.activityId,
      phase,
      terminalId: activity.terminalId,
      commandLine: activity.commandLine,
      startedAt: activity.startedAt,
      elapsedMs: Date.now() - activity.startedAt,
      exitCode: phase === "end" ? exitCode : undefined,
    };
    this.sink.send("activity:update", payload);
  }

  private stopRunning(terminalId: string): void {
    const prev = this.running.get(terminalId);
    if (!prev) return;
    clearInterval(prev.timer);
    this.running.delete(terminalId);
  }

  private status(): WorkspaceStatus {
    if (this.running.size > 0) return "running";
    if (this.lastExitCode == null) return "idle";
    return this.lastExitCode === 0 ? "passing" : "failing";
  }

  private emitSnapshot(): void {
    const anyRunning = [...this.running.values()][0];
    const payload: WidgetSnapshotPayload = {
      workspaceName: this.workspaceName,
      status: this.status(),
      lastCommand: this.lastCommand,
      lastExitCode: this.lastExitCode,
      lastEndedAt: this.lastEndedAt,
      runningCommand: anyRunning?.commandLine ?? null,
      runningSince: anyRunning?.startedAt ?? null,
      updatedAt: Date.now(),
    };
    this.sink.send("widget:snapshot", payload);
  }
}
