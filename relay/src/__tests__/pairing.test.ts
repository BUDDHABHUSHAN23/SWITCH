import { PairingBroker } from "../pairing";
import { SessionRegistry } from "../sessions";

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

function main(): void {
  // 1. Basic init → complete round trip
  {
    const sess = new SessionRegistry();
    const broker = new PairingBroker(sess);
    const init = broker.init("fp-1", "web");
    assert(/^\d{6}$/.test(init.code), "code should be 6 digits");
    assert(init.extToken.length === 64, "extToken should be 32 bytes hex");
    const done = broker.complete(init.code, "phone", "1.2.3.4");
    assert(!("error" in done), "pair should succeed");
    if (!("error" in done)) {
      assert(done.fingerprint === "fp-1", "fingerprint mismatch");
      assert(done.deviceToken !== init.extToken, "app and ext tokens must differ");
      assert(done.linked === false, "fresh pair, not linked");
    }
    const status = broker.status(init.code);
    assert("deviceToken" in status, "status should return ext token after completion");
  }

  // 2. Bad code → invalid_code
  {
    const sess = new SessionRegistry();
    const broker = new PairingBroker(sess);
    const done = broker.complete("999999", "phone", "1.2.3.4");
    assert("error" in done && done.error === "pair.invalid_code", "expected pair.invalid_code");
  }

  // 3. Rate-limited after 5 attempts from same IP
  {
    const sess = new SessionRegistry();
    const broker = new PairingBroker(sess);
    for (let i = 0; i < 5; i++) broker.complete("999999", "phone", "9.9.9.9");
    const r = broker.complete("999999", "phone", "9.9.9.9");
    assert("error" in r && r.error === "pair.rate_limited", "expected pair.rate_limited");
  }

  // 4. Different IPs are independent
  {
    const sess = new SessionRegistry();
    const broker = new PairingBroker(sess);
    for (let i = 0; i < 5; i++) broker.complete("999999", "phone", "9.9.9.9");
    const r = broker.complete("999999", "phone", "1.1.1.1");
    assert("error" in r && r.error === "pair.invalid_code", "different IP should NOT hit rate limit");
  }

  // 5. Existing device token → linked mode adds fingerprint, reuses appToken
  {
    const sess = new SessionRegistry();
    const broker = new PairingBroker(sess);
    const a = broker.init("fp-A", "A");
    const doneA = broker.complete(a.code, "phone", "1.1.1.1");
    if ("error" in doneA) throw new Error("init A failed");
    const b = broker.init("fp-B", "B");
    const doneB = broker.complete(b.code, "phone", "1.1.1.1", doneA.deviceToken);
    if ("error" in doneB) throw new Error("init B failed");
    assert(doneB.linked === true, "second pair should be linked");
    assert(doneB.deviceToken === doneA.deviceToken, "linked pair should reuse token");
    const dev = sess.deviceByToken(doneA.deviceToken)!;
    assert(dev.fingerprints.has("fp-A") && dev.fingerprints.has("fp-B"), "device should have both fingerprints");
  }

  // 6. Linked-mode with unknown existing token creates fresh device
  {
    const sess = new SessionRegistry();
    const broker = new PairingBroker(sess);
    const init = broker.init("fp-x", "x");
    const done = broker.complete(init.code, "phone", "2.2.2.2", "not-a-real-token");
    if ("error" in done) throw new Error("should have succeeded even with bad existing token");
    assert(done.linked === false, "bad existing token should fall back to fresh device");
  }

  console.log("pairing tests passed");
}

try {
  main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
