import { randomUUID } from "node:crypto";
import {
  createCrashRound,
  publicCrashRound,
  revealCrashRound,
  verifyCrashReveal,
} from "./crash-provably-fair.mjs";

const MAX_HISTORY = 30;
const ROUND_CURVE_RATE = 0.42;
const MAX_ROUND_MS = 15_000;

function safeGift(snapshot) {
  if (snapshot == null) return null;
  if (typeof snapshot !== "object" || typeof snapshot.slug !== "string" ||
      !/^[A-Za-z0-9_-]{1,110}-[1-9][0-9]{0,11}$/.test(snapshot.slug) ||
      typeof snapshot.collection !== "string" || !Number.isSafeInteger(snapshot.number)) {
    throw new Error("Некорректная ссылка на Telegram Collectible Gift");
  }
  return {
    slug: snapshot.slug,
    collection: snapshot.collection.slice(0, 100),
    number: snapshot.number,
    model: typeof snapshot.model === "string" ? snapshot.model.slice(0, 80) : null,
    backdrop: typeof snapshot.backdrop === "string" ? snapshot.backdrop.slice(0, 80) : null,
    symbol: typeof snapshot.symbol === "string" ? snapshot.symbol.slice(0, 80) : null,
    modelMediaUrl: typeof snapshot.modelMediaUrl === "string" &&
      /^\/api\/v1\/media\/telegram\/[A-Za-z0-9_-]{5,512}$/.test(snapshot.modelMediaUrl)
      ? snapshot.modelMediaUrl : null,
  };
}

function dto(row) {
  if (!row) return null;
  const ended = row.status === "CRASHED";
  const round = {
    id: row.id,
    mode: "TEST",
    version: Number(row.version),
    status: row.status,
    clientSeed: row.client_seed,
    nonce: Number(row.nonce),
    commitment: row.commitment,
    startedAt: Number(row.started_at),
    endsAt: Number(row.ends_at),
    endedAt: row.ended_at == null ? null : Number(row.ended_at),
    selectedGift: row.selected_gift_snapshot ? JSON.parse(row.selected_gift_snapshot) : null,
  };
  if (ended) round.reveal = revealCrashRound({
    version: Number(row.version),
    mode: "TEST",
    clientSeed: row.client_seed,
    nonce: Number(row.nonce),
    commitment: row.commitment,
    serverSeed: row.server_seed,
    crashAtCents: Number(row.crash_at_cents),
  });
  return round;
}

export class CrashRounds {
  constructor(repo) { this.repo = repo; }

  async initialize() {
    await this.repo.exec(`
      CREATE TABLE IF NOT EXISTS crash_round_nonces (
        user_id TEXT PRIMARY KEY,
        nonce BIGINT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS crash_rounds (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        client_seed TEXT NOT NULL,
        nonce BIGINT NOT NULL,
        commitment TEXT NOT NULL,
        server_seed TEXT NOT NULL,
        crash_at_cents INTEGER NOT NULL,
        started_at BIGINT NOT NULL,
        ends_at BIGINT NOT NULL,
        ended_at BIGINT,
        selected_gift_slug TEXT,
        selected_gift_snapshot TEXT,
        status TEXT NOT NULL,
        UNIQUE(user_id, nonce)
      );
      CREATE INDEX IF NOT EXISTS crash_rounds_user_started
        ON crash_rounds(user_id, started_at DESC);
    `);
  }

  async #settleDue(userId, now) {
    await this.repo.run(
      "UPDATE crash_rounds SET status='CRASHED', ended_at=ends_at WHERE user_id=? AND status='RUNNING' AND ends_at<=?",
      userId, now,
    );
  }

  async start(userId, { clientSeed, selectedGift = null } = {}) {
    if (typeof userId !== "string" || !userId || userId.length > 128)
      throw new Error("Требуется авторизация");
    if (typeof clientSeed !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(clientSeed))
      throw new Error("Client seed: используйте 1–64 символа A–Z, a–z, 0–9, _ или -");
    const gift = safeGift(selectedGift);
    return this.repo.tx(async () => {
      const now = Date.now();
      await this.#settleDue(userId, now);
      const active = await this.repo.get(
        "SELECT * FROM crash_rounds WHERE user_id=? AND status='RUNNING' ORDER BY started_at DESC LIMIT 1",
        userId,
      );
      if (active) return dto(active);

      const latest = await this.repo.get(
        "SELECT started_at FROM crash_rounds WHERE user_id=? ORDER BY started_at DESC LIMIT 1",
        userId,
      );
      if (latest && now - Number(latest.started_at) < 1200)
        throw new Error("Подождите немного перед следующим раундом");

      await this.repo.run(
        "INSERT INTO crash_round_nonces(user_id,nonce) VALUES (?,0) ON CONFLICT(user_id) DO NOTHING",
        userId,
      );
      const nonceRow = await this.repo.get(
        "SELECT nonce FROM crash_round_nonces WHERE user_id=?",
        userId,
      );
      const nonce = Number(nonceRow.nonce);
      await this.repo.run(
        "UPDATE crash_round_nonces SET nonce=? WHERE user_id=?",
        nonce + 1, userId,
      );
      const generated = createCrashRound({ clientSeed, nonce });
      const duration = Math.max(900, Math.min(
        MAX_ROUND_MS,
        Math.round(Math.log(generated.crashAtCents / 100) / ROUND_CURVE_RATE * 1000),
      ));
      const id = randomUUID();
      const endsAt = now + duration;
      await this.repo.run(
        "INSERT INTO crash_rounds(id,user_id,version,client_seed,nonce,commitment,server_seed,crash_at_cents,started_at,ends_at,ended_at,selected_gift_slug,selected_gift_snapshot,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        id, userId, generated.version, generated.clientSeed, generated.nonce,
        generated.commitment, generated.serverSeed, generated.crashAtCents,
        now, endsAt, null, gift?.slug || null, gift ? JSON.stringify(gift) : null, "RUNNING",
      );
      return dto(await this.repo.get("SELECT * FROM crash_rounds WHERE id=?", id));
    });
  }

  async current(userId) {
    return this.repo.tx(async () => {
      await this.#settleDue(userId, Date.now());
      const row = await this.repo.get(
        "SELECT * FROM crash_rounds WHERE user_id=? AND status='RUNNING' ORDER BY started_at DESC LIMIT 1",
        userId,
      );
      return dto(row);
    });
  }

  async history(userId) {
    return this.repo.tx(async () => {
      await this.#settleDue(userId, Date.now());
      const rows = await this.repo.all(
        "SELECT * FROM crash_rounds WHERE user_id=? ORDER BY started_at DESC LIMIT ?",
        userId, MAX_HISTORY,
      );
      return rows.map(dto);
    });
  }

  async get(userId, id) {
    if (typeof id !== "string" || id.length > 64) return null;
    return this.repo.tx(async () => {
      await this.#settleDue(userId, Date.now());
      return dto(await this.repo.get(
        "SELECT * FROM crash_rounds WHERE id=? AND user_id=?",
        id, userId,
      ));
    });
  }

  verify(reveal) {
    return { valid: verifyCrashReveal(reveal), protocol: "MINION-CRASH-v1" };
  }
}
