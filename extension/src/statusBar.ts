import * as vscode from "vscode";

export type ConnectionState = "disconnected" | "connecting" | "connected";

export interface StatusBarState {
  connection: ConnectionState;
  workspace?: string;
  pairedDevices: number;
  runningCommand?: string | null;
}

const ICONS: Record<ConnectionState, string> = {
  disconnected: "$(circle-slash)",
  connecting: "$(sync~spin)",
  connected: "$(broadcast)",
};

export class StatusBar {
  private item: vscode.StatusBarItem;
  private state: StatusBarState = {
    connection: "disconnected",
    pairedDevices: 0,
  };

  constructor() {
    this.item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100,
    );
    this.item.name = "Mobile VS";
    this.item.command = "mobileVs.showStatus";
    this.item.tooltip = new vscode.MarkdownString(
      "**Mobile VS** — click for connection status.\n\n" +
        "- `Mobile VS: Pair Phone` to add a device\n" +
        "- `Mobile VS: Manage Paired Devices` to unpair",
    );
    this.render();
    this.item.show();
  }

  update(patch: Partial<StatusBarState>): void {
    this.state = { ...this.state, ...patch };
    this.render();
  }

  dispose(): void {
    this.item.dispose();
  }

  private render(): void {
    const { connection, pairedDevices, workspace, runningCommand } = this.state;
    const icon = ICONS[connection];
    const parts: string[] = [icon, "Mobile VS"];
    if (workspace) parts.push(`· ${workspace}`);
    if (pairedDevices > 0) parts.push(`· ${pairedDevices} device${pairedDevices === 1 ? "" : "s"}`);
    if (runningCommand) parts.push(`· running: ${truncate(runningCommand, 24)}`);
    this.item.text = parts.join(" ");
    this.item.backgroundColor =
      connection === "disconnected"
        ? new vscode.ThemeColor("statusBarItem.warningBackground")
        : undefined;
  }
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}
