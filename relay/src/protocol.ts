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
