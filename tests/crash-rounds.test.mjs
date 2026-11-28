import test from "node:test";
import assert from "node:assert/strict";
import { SQLiteRepository } from "../packages/database/repository.mjs";
import { CrashRounds } from "../packages/crash-rounds.mjs";
import { verifyCrashReveal } from "../packages/crash-provably-fair.mjs";

async function setup() {
  const repo = await SQLiteRepository.open(":memory:");
  const rounds = new CrashRounds(repo);
  await rounds.initialize();
  return { repo, rounds };
}

test("TEST round publishes commitment only; server secret and outcome stay private", async () => {
  const { repo, rounds } = await setup();
  const round = await rounds.start("player-1", { clientSeed: "browser-seed-01" });
  assert.equal(round.mode, "TEST");
  assert.equal(round.status, "RUNNING");
  assert.match(round.commitment, /^[a-f0-9]{64}$/);
  assert.equal("serverSeed" in round, false);
  assert.equal("crashAtCents" in round, false);
  assert.equal("endsAt" in round, false);
  await repo.close();
});

test("round reveal appears only after server deadline and independently verifies", async () => {
  const { repo, rounds } = await setup();
  const round = await rounds.start("player-1", { clientSeed: "browser-seed-02" });
  assert.equal(round.reveal, undefined);
  await repo.run("UPDATE crash_rounds SET ends_at=0 WHERE id=?", round.id);
  const history = await rounds.history("player-1");
  assert.equal(history.length, 1);
  assert.equal(history[0].status, "CRASHED");
  assert.equal(verifyCrashReveal(history[0].reveal), true);
  assert.equal(history[0].reveal.commitment, round.commitment);
  await repo.close();
});

test("concurrent starts cannot create parallel active rounds for one player", async () => {
  const { repo, rounds } = await setup();
  const [a,b] = await Promise.all([
    rounds.start("player-1", { clientSeed: "seed-a" }),
    rounds.start("player-1", { clientSeed: "seed-b" }),
  ]);
  assert.equal(a.id, b.id);
  assert.equal((await rounds.history("player-1")).filter(x=>x.status==="RUNNING").length, 1);
  await repo.close();
});

test("nonce is isolated per user and increments per completed round", async () => {
  const { repo, rounds } = await setup();
  const a = await rounds.start("player-a", { clientSeed: "same-seed" });
  const b = await rounds.start("player-b", { clientSeed: "same-seed" });
  assert.equal(a.nonce, 0);
  assert.equal(b.nonce, 0);
  await repo.run("UPDATE crash_rounds SET ends_at=0, started_at=0 WHERE id=?", a.id);
  const a2 = await rounds.start("player-a", { clientSeed: "same-seed" });
  assert.equal(a2.nonce, 1);
  await repo.close();
});

test("selected collectible is stored only as a sanitized display reference", async () => {
  const { repo, rounds } = await setup();
  const selectedGift = {
    slug: "GiftCollection-123",
    collection: "Gift Collection",
    number: 123,
    model: "Blue",
    modelMediaUrl: "/api/v1/media/telegram/valid_file_id_123",
    transferStars: 999999,
    owner: "someone-else",
  };
  const round = await rounds.start("player-1", { clientSeed: "seed-gift", selectedGift });
  assert.deepEqual(round.selectedGift, {
    slug: "GiftCollection-123",
    collection: "Gift Collection",
    number: 123,
    model: "Blue",
    backdrop: null,
    symbol: null,
    modelMediaUrl: "/api/v1/media/telegram/valid_file_id_123",
  });
  assert.equal("stake" in round, false);
  assert.equal("payout" in round, false);
  await repo.close();
});

test("foreign user cannot fetch another player's round", async () => {
  const { repo, rounds } = await setup();
  const round = await rounds.start("player-1", { clientSeed: "private-round" });
  assert.equal(await rounds.get("player-2", round.id), null);
  await repo.close();
});

test("fairness verifier rejects tampered reveal", async () => {
  const { repo, rounds } = await setup();
  const round = await rounds.start("player-1", { clientSeed: "verify-seed" });
  await repo.run("UPDATE crash_rounds SET ends_at=0 WHERE id=?", round.id);
  const [finished] = await rounds.history("player-1");
  assert.equal(rounds.verify(finished.reveal).valid, true);
  assert.equal(rounds.verify({ ...finished.reveal, crashAtCents: finished.reveal.crashAtCents + 1 }).valid, false);
  await repo.close();
});
