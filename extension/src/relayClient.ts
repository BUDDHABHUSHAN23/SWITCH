import * as vscode from "vscode";
import WebSocket from "ws";
import { ulid } from "ulid";
import {
  Envelope,
  ErrorPayload,
  HelloPayload,
  MessageType,
  PROTOCOL_VERSION,
} from "./protocol";
import { validateFrame } from "./validate";

type State = "disconnected" | "connecting" | "connected";

export interface RelayHandlers {
  onOpen: () => void;
  onMessage: (env: Envelope) => void;
  onClose: () => void;
  onError: (err: ErrorPayload) => void;
  onConnecting?: () => void;
}

export class RelayClient {
  private ws: WebSocket | undefined;
  private retryDelay = 1000;
  private retryTimer: NodeJS.Timeout | undefined;
  private disposed = false;
  state: State = "disconnected";

  constructor(
    private readonly output: vscode.OutputChannel,
    private readonly handlers: RelayHandlers,
    private readonly getHello: () => Promise<HelloPayload | null>,
  ) {}

  connect(): void {
    if (this.disposed || this.state !== "disconnected") return;
    this.state = "connecting";
    this.handlers.onConnecting?.();
    void this._connect();
  }

  private async _connect(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("mobileVs");
    const url = cfg.get<string>("relayUrl", "");
    if (!url) {
      this.log("relay URL not configured");
      this.state = "disconnected";
      return;
    }
    const hello = await this.getHello();
    if (!hello) {
      this.log("no device token yet — run 'Mobile VS: Pair Phone'");
      this.state = "disconnected";
      return;
    }

    this.log(`connecting to ${url}`);
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.on("open", () => {
      this.state = "connected";
      this.retryDelay = 1000;
      this.send("hello", hello);
      this.handlers.onOpen();
    });
    ws.on("message", (data) => this.handleMessage(data.toString()));
    ws.on("close", () => {
      this.state = "disconnected";
      this.ws = undefined;
      this.handlers.onClose();
      this.scheduleReconnect();
    });
    ws.on("error", (err) => this.log(`socket error: ${err.message}`));
  }

  send<T>(type: MessageType, payload: T): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const env: Envelope<T> = {
      v: PROTOCOL_VERSION,
      id: ulid(),
      type,
      ts: Date.now(),
      src: "ext",
      payload,
    };
    this.ws.send(JSON.stringify(env));
  }

  reconnect(): void {
    this.ws?.close();
    this.ws = undefined;
    this.state = "disconnected";
    this.connect();
  }

  dispose(): void {
    this.disposed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.ws?.close();
    this.ws = undefined;
    this.state = "disconnected";
  }

  private handleMessage(raw: string): void {
    const check = validateFrame(raw);
    if (!check.ok) {
      this.log(`dropped frame: ${check.error.code} — ${check.error.message}`);
      this.handlers.onError({ ...check.error, retriable: false });
      return;
    }
    this.handlers.onMessage(check.env);
  }

  private scheduleReconnect(): void {
    if (this.disposed) return;
    const delay = Math.min(this.retryDelay, 30_000);
    this.log(`reconnecting in ${delay}ms`);
    this.retryTimer = setTimeout(() => this.connect(), delay);
    this.retryDelay *= 2;
  }

  private log(msg: string): void {
    this.output.appendLine(`[relay] ${msg}`);
  }
}
