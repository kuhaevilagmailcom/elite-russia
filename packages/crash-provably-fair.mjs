import {createHash, createHmac, randomBytes, timingSafeEqual} from "node:crypto";

const ENTROPY_SPACE = 1n << 52n;
const MAX_MULTIPLIER_CENTS = 10_000;

function validSeed(value, label) {
  if (typeof value !== "string" || value.length < 1 || value.length > 128) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

function digestToInteger(hex) {
  return BigInt(`0x${hex.slice(0, 13)}`);
}

/**
 * Crash outcome v1.
 *
 * The server publishes SHA-256(serverSeed) before a round. After the round,
 * the seed is revealed and anyone can reproduce the HMAC outcome.
 * A 1/101 instant-crash bucket gives the formula its documented house edge.
 * Outcomes are integer hundredths and capped at 100.00x.
 */
export function crashCommit(serverSeed) {
  validSeed(serverSeed, "server seed");
  return createHash("sha256").update(serverSeed, "utf8").digest("hex");
}

export function crashPointCents({serverSeed, clientSeed, nonce}) {
  validSeed(serverSeed, "server seed");
  validSeed(clientSeed, "client seed");
  if (!Number.isSafeInteger(nonce) || nonce < 0) throw new Error("Invalid nonce");

  const digest = createHmac("sha256", serverSeed)
    .update(`${clientSeed}:${nonce}`, "utf8")
    .digest("hex");
  const h = digestToInteger(digest);

  if (h % 101n === 0n) return 100;
  const numerator = 100n * ENTROPY_SPACE - h;
  const denominator = ENTROPY_SPACE - h;
  const cents = Number(numerator / denominator);
  return Math.max(100, Math.min(MAX_MULTIPLIER_CENTS, cents));
}

export function createCrashRound({clientSeed, nonce, serverSeed = randomBytes(32).toString("hex")} = {}) {
  validSeed(clientSeed, "client seed");
  if (!Number.isSafeInteger(nonce) || nonce < 0) throw new Error("Invalid nonce");
  return Object.freeze({
    version: 1,
    mode: "TEST",
    clientSeed,
    nonce,
    commitment: crashCommit(serverSeed),
    // Keep the secret only in the round controller; do not send this object to clients.
    serverSeed,
    crashAtCents: crashPointCents({serverSeed, clientSeed, nonce}),
  });
}

export function publicCrashRound(round) {
  if (!round || round.mode !== "TEST" || round.version !== 1) {
    throw new Error("Unsupported crash round");
  }
  return Object.freeze({
    version: round.version,
    mode: "TEST",
    clientSeed: round.clientSeed,
    nonce: round.nonce,
    commitment: round.commitment,
  });
}

export function revealCrashRound(round) {
  if (!round || crashCommit(round.serverSeed) !== round.commitment) {
    throw new Error("Crash round commitment mismatch");
  }
  return Object.freeze({
    ...publicCrashRound(round),
    serverSeed: round.serverSeed,
    crashAtCents: round.crashAtCents,
  });
}

export function verifyCrashReveal(reveal) {
  try {
    if (!reveal || reveal.version !== 1 || typeof reveal.commitment !== "string" ||
        typeof reveal.serverSeed !== "string" || typeof reveal.clientSeed !== "string" ||
        !Number.isSafeInteger(reveal.nonce) || !Number.isSafeInteger(reveal.crashAtCents)) {
      return false;
    }
    const actualCommit = Buffer.from(crashCommit(reveal.serverSeed), "hex");
    const expectedCommit = Buffer.from(reveal.commitment, "hex");
    if (actualCommit.length !== expectedCommit.length ||
        !timingSafeEqual(actualCommit, expectedCommit)) return false;
    return crashPointCents(reveal) === reveal.crashAtCents;
  } catch {
    return false;
  }
}
