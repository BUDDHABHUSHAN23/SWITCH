import { EventEmitter } from "events";
import { SessionRegistry, Device } from "../sessions";

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

// Minimal fake WS — enough for the routing surface the registry uses.
class FakeWS extends EventEmitter {
  readyState = 1;
  sent: string[] = [];
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
}

function mkDev(kind: "ext" | "app", label: string, fps: string[]): Device {
  return {
    token: `${kind}-${label}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    fingerprints: new Set(fps),
    label,
    lastSeen: Date.now(),
  };
}

function main(): void {
  // 1. Route ext→app
  {
    const sess = new SessionRegistry();
    const ext = mkDev("ext", "vs", ["fp-1"]);
    const app = mkDev("app", "phone", ["fp-1"]);
    sess.registerDevice(ext); sess.registerDevice(app);
    const extWs = new FakeWS() as unknown as import("ws").WebSocket;
    const appWs = new FakeWS() as unknown as import("ws").WebSocket;
    sess.attach(extWs, ext, "fp-1");
    sess.attach(appWs, app, "fp-1");
    sess.route(extWs, { v: 1, id: "1", type: "cmd:start", ts: 0, src: "ext", payload: { x: 1 } });
    assert((appWs as unknown as FakeWS).sent.length === 1, "app should receive ext frame");
    assert((extWs as unknown as FakeWS).sent.length === 0, "ext should not receive its own frame");
  }

  // 2. session:switch across fingerprints
  {
    const sess = new SessionRegistry();
    const ext1 = mkDev("ext", "vs1", ["fp-A"]);
    const ext2 = mkDev("ext", "vs2", ["fp-B"]);
    const app = mkDev("app", "phone", ["fp-A", "fp-B"]);
    [ext1, ext2, app].forEach((d) => sess.registerDevice(d));

    const e1 = new FakeWS() as unknown as import("ws").WebSocket;
    const e2 = new FakeWS() as unknown as import("ws").WebSocket;
    const a  = new FakeWS() as unknown as import("ws").WebSocket;
    sess.attach(e1, ext1, "fp-A");
    sess.attach(e2, ext2, "fp-B");
    sess.attach(a,  app,  "fp-A");

    // Route from ext1 → phone attached to fp-A → receives
    sess.route(e1, { v: 1, id: "x", type: "cmd:start", ts: 0, src: "ext", payload: { x: 1 } });
    assert((a as unknown as FakeWS).sent.length === 1, "phone on fp-A should receive from ext1");

    // Switch phone to fp-B
    const newSess = sess.switchFingerprint(a, "fp-B");
    assert(!!newSess && newSess.fingerprint === "fp-B", "switch failed");

    // Route from ext1 → phone is no longer on fp-A → no new frame
    sess.route(e1, { v: 1, id: "y", type: "cmd:start", ts: 0, src: "ext", payload: { x: 2 } });
    assert((a as unknown as FakeWS).sent.length === 1, "phone on fp-B should NOT receive from ext1");

    // Route from ext2 → phone is on fp-B → receives
    sess.route(e2, { v: 1, id: "z", type: "cmd:start", ts: 0, src: "ext", payload: { x: 3 } });
    assert((a as unknown as FakeWS).sent.length === 2, "phone on fp-B should receive from ext2");
  }

  // 3. switch to a fingerprint the device isn't paired with is denied
  {
    const sess = new SessionRegistry();
    const app = mkDev("app", "phone", ["fp-only"]);
    sess.registerDevice(app);
    const ws = new FakeWS() as unknown as import("ws").WebSocket;
    sess.attach(ws, app, "fp-only");
    const r = sess.switchFingerprint(ws, "fp-other");
    assert(r === null, "should deny switch to unpaired fingerprint");
  }

  // 4. workspacesForDevice
  {
    const sess = new SessionRegistry();
    const app = mkDev("app", "phone", ["fp-1", "fp-2"]);
    sess.registerDevice(app);
    sess.ensureSession("fp-1", "Alpha");
    sess.ensureSession("fp-2", "Beta");
    const list = sess.workspacesForDevice(app.token);
    assert(list.length === 2, "should list 2 workspaces");
    assert(list.some((w) => w.label === "Alpha"), "Alpha missing");
    assert(list.some((w) => w.label === "Beta"), "Beta missing");
  }

  console.log("sessions tests passed");
}

try {
  main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
