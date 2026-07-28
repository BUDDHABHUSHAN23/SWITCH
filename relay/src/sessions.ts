import { WebSocket } from "ws";
import { Envelope } from "./protocol";

export type DeviceKind = "ext" | "app";

export interface Device {
  token: string;
  kind: DeviceKind;
  fingerprints: Set<string>;
  label: string;
  lastSeen: number;
}

export interface Session {
  fingerprint: string;
  label: string;
  ext: WebSocket | null;
  phones: Set<WebSocket>;
  cursor: number;
  buffer: BufferedEvent[];
}

export interface BufferedEvent {
  cursor: number;
  env: Envelope;
}

interface Attachment {
  device: Device;
  activeFingerprint: string;
}

const BUFFER_SIZE = 500;

export class SessionRegistry {
  private sessions = new Map<string, Session>();
  private devices = new Map<string, Device>();
  private attachments = new WeakMap<WebSocket, Attachment>();

  registerDevice(d: Device): void {
    this.devices.set(d.token, d);
  }

  addFingerprintToDevice(token: string, fingerprint: string): boolean {
    const d = this.devices.get(token);
    if (!d) return false;
    d.fingerprints.add(fingerprint);
    return true;
  }

  ensureSession(fingerprint: string, label?: string): Session {
    let s = this.sessions.get(fingerprint);
    if (!s) {
      s = {
        fingerprint,
        label: label ?? fingerprint.slice(0, 8),
        ext: null,
        phones: new Set(),
        cursor: 0,
        buffer: [],
      };
      this.sessions.set(fingerprint, s);
    } else if (label) {
      s.label = label;
    }
    return s;
  }

  deviceByToken(token: string): Device | undefined {
    return this.devices.get(token);
  }

  attach(ws: WebSocket, device: Device, preferredFingerprint?: string): Session | null {
    const fingerprint = this.pickFingerprint(device, preferredFingerprint);
    if (!fingerprint) return null;
    const session = this.ensureSession(fingerprint);
    device.lastSeen = Date.now();
    this.attachments.set(ws, { device, activeFingerprint: fingerprint });
    if (device.kind === "ext") session.ext = ws;
    else session.phones.add(ws);
    return session;
  }

  detach(ws: WebSocket): void {
    const att = this.attachments.get(ws);
    if (!att) return;
    const session = this.sessions.get(att.activeFingerprint);
    if (!session) return;
    if (att.device.kind === "ext" && session.ext === ws) session.ext = null;
    else session.phones.delete(ws);
    this.attachments.delete(ws);
  }

  switchFingerprint(ws: WebSocket, fingerprint: string): Session | null {
    const att = this.attachments.get(ws);
    if (!att) return null;
    if (!att.device.fingerprints.has(fingerprint)) return null;
    const oldSession = this.sessions.get(att.activeFingerprint);
    if (oldSession) {
      if (att.device.kind === "ext" && oldSession.ext === ws) oldSession.ext = null;
      else oldSession.phones.delete(ws);
    }
    const newSession = this.ensureSession(fingerprint);
    if (att.device.kind === "ext") newSession.ext = ws;
    else newSession.phones.add(ws);
    att.activeFingerprint = fingerprint;
    return newSession;
  }

  deviceOf(ws: WebSocket): Device | undefined {
    return this.attachments.get(ws)?.device;
  }

  activeSessionOf(ws: WebSocket): Session | undefined {
    const att = this.attachments.get(ws);
    if (!att) return undefined;
    return this.sessions.get(att.activeFingerprint);
  }

  session(fingerprint: string): Session | undefined {
    return this.sessions.get(fingerprint);
  }

  route(fromWs: WebSocket, env: Envelope): void {
    const att = this.attachments.get(fromWs);
    if (!att) return;
    const session = this.sessions.get(att.activeFingerprint);
    if (!session) return;
    session.cursor += 1;
    session.buffer.push({ cursor: session.cursor, env });
    if (session.buffer.length > BUFFER_SIZE) session.buffer.shift();

    const targets: WebSocket[] =
      att.device.kind === "ext" ? [...session.phones] : session.ext ? [session.ext] : [];
    for (const t of targets) {
      if (t.readyState === WebSocket.OPEN) t.send(JSON.stringify(env));
    }
  }

  replayFrom(session: Session, cursor: number): BufferedEvent[] {
    return session.buffer.filter((b) => b.cursor > cursor);
  }

  workspacesForDevice(deviceToken: string): Array<{ fingerprint: string; label: string; online: boolean }> {
    const d = this.devices.get(deviceToken);
    if (!d) return [];
    return [...d.fingerprints].map((fp) => {
      const s = this.sessions.get(fp);
      return {
        fingerprint: fp,
        label: s?.label ?? fp.slice(0, 8),
        online: !!s?.ext,
      };
    });
  }

  revokeDevice(token: string): void {
    this.devices.delete(token);
  }

  private pickFingerprint(device: Device, preferred?: string): string | null {
    if (preferred && device.fingerprints.has(preferred)) return preferred;
    const first = device.fingerprints.values().next().value;
    return first ?? null;
  }
}
