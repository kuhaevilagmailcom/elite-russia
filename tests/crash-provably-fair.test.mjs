import test from "node:test";
import assert from "node:assert/strict";
import {
  crashCommit,
  crashPointCents,
  createCrashRound,
  publicCrashRound,
  revealCrashRound,
  verifyCrashReveal,
} from "../packages/crash-provably-fair.mjs";

test("crash outcome is deterministic for a server seed, client seed and nonce", () => {
  const input = {serverSeed: "server-seed-fixture", clientSeed: "player-seed", nonce: 7};
  assert.equal(crashPointCents(input), crashPointCents(input));
  assert.ok(crashPointCents(input) >= 100);
  assert.ok(crashPointCents(input) <= 10_000);
  assert.notEqual(crashPointCents(input), crashPointCents({...input, nonce: 8}));
});

test("public round exposes commitment but never server seed or outcome", () => {
  const round = createCrashRound({
    serverSeed: "test-only-secret-seed",
    clientSeed: "test-client-seed",
    nonce: 3,
  });
  const published = publicCrashRound(round);
  assert.equal(published.mode, "TEST");
  assert.equal(published.commitment, crashCommit(round.serverSeed));
  assert.equal("serverSeed" in published, false);
  assert.equal("crashAtCents" in published, false);
});

test("revealed round can be independently verified", () => {
  const round = createCrashRound({
    serverSeed: "test-only-secret-seed",
    clientSeed: "test-client-seed",
    nonce: 3,
  });
  const reveal = revealCrashRound(round);
  assert.equal(verifyCrashReveal(reveal), true);
  assert.equal(verifyCrashReveal({...reveal, crashAtCents: reveal.crashAtCents + 1}), false);
  assert.equal(verifyCrashReveal({...reveal, serverSeed: "tampered"}), false);
});

test("invalid seeds and nonces are rejected", () => {
  assert.throws(() => crashCommit(""));
  assert.throws(() => crashPointCents({serverSeed: "s", clientSeed: "c", nonce: -1}));
  assert.throws(() => createCrashRound({clientSeed: "c", nonce: 1.5}));
  assert.equal(verifyCrashReveal(null), false);
});
