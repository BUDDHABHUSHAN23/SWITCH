import * as crypto from "crypto";
import { SessionRegistry } from "./sessions";

interface PendingPair {
  code: string;
  createdAt: number;
  extToken: string;
  extFingerprint: string;
  extLabel: string;
  appToken?: string;
}

const PAIR_TTL_MS = 5 * 60_000;

export class PairingBroker {
  private pending = new Map<string, PendingPair>();
  private rateLimit = new Map<string, number[]>();

  constructor(private readonly sessions: SessionRegistry) {}

  init(extFingerprint: string, extLabel: string): { code: string; extToken: string; expiresIn: number } {
    this.gc();
    const code = String(100000 + crypto.randomInt(900000));
    const extToken = crypto.randomBytes(32).toString("hex");
    this.pending.set(code, {
      code,
      createdAt: Date.now(),
      extToken,
      extFingerprint,
      extLabel,
    });
    this.sessions.registerDevice({
      token: extToken,
      kind: "ext",
      fingerprints: new Set([extFingerprint]),
      label: extLabel || "VS Code",
      lastSeen: Date.now(),
    });
    this.sessions.ensureSession(extFingerprint, extLabel);
    return { code, extToken, expiresIn: Math.floor(PAIR_TTL_MS / 1000) };
  }

  complete(
    code: string,
    phoneLabel: string,
    clientIp: string,
    existingDeviceToken?: string,
  ): { deviceToken: string; extToken: string; fingerprint: string; linked: boolean } | { error: string } {
    if (!this.checkRate(clientIp)) return { error: "pair.rate_limited" };
    this.gc();
    const pending = this.pending.get(code);
    if (!pending) return { error: "pair.invalid_code" };

    let appToken = existingDeviceToken;
    let linked = false;
    const existing = appToken ? this.sessions.deviceByToken(appToken) : undefined;
    if (existing && existing.kind === "app") {
      this.sessions.addFingerprintToDevice(existing.token, pending.extFingerprint);
      linked = true;
    } else {
      appToken = crypto.randomBytes(32).toString("hex");
      this.sessions.registerDevice({
        token: appToken,
        kind: "app",
        fingerprints: new Set([pending.extFingerprint]),
        label: phoneLabel,
        lastSeen: Date.now(),
      });
    }
    pending.appToken = appToken;
    return {
      deviceToken: appToken!,
      extToken: pending.extToken,
      fingerprint: pending.extFingerprint,
      linked,
    };
  }

  status(code: string): { pending: true } | { deviceToken: string } {
    this.gc();
    const p = this.pending.get(code);
    if (!p) return { pending: true };
    if (p.appToken) {
      this.pending.delete(code);
      return { deviceToken: p.extToken };
    }
    return { pending: true };
  }

  private checkRate(ip: string): boolean {
    const now = Date.now();
    const window = 60_000;
    const hits = (this.rateLimit.get(ip) ?? []).filter((t) => now - t < window);
    if (hits.length >= 5) return false;
    hits.push(now);
    this.rateLimit.set(ip, hits);
    return true;
  }

  private gc(): void {
    const now = Date.now();
    for (const [code, p] of this.pending) {
      if (now - p.createdAt > PAIR_TTL_MS) this.pending.delete(code);
    }
  }
}
