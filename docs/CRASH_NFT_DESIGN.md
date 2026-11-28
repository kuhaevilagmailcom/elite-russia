# MINION CRASH — Telegram Collectible Gifts

## Current delivery: provably-fair TEST engine only

The first implementation is deliberately limited to deterministic round outcomes and public verification. It does **not** accept gift references, lock assets, move gifts, create financial liabilities, or award prizes. It is not a playable real-asset gambling service.

### Round protocol v1

1. Generate a cryptographically random 32-byte server seed.
2. Before the round, publish `SHA-256(serverSeed)`, the client seed, nonce and protocol version.
3. Derive the crash point from `HMAC-SHA256(serverSeed, clientSeed + ":" + nonce)`.
4. Use the first 52 digest bits, a documented 1/101 instant-crash bucket, integer hundredths and a 100.00x cap.
5. Reveal the server seed after the round. Clients can verify both the commitment and the crash point with `verifyCrashReveal`.

The secret seed must remain server-side until the round is irrevocably complete. Never return the complete internal round object from an API.

### Telegram gift asset model (not implemented)

A Telegram Collectible Gift is not an image URL or an on-chain TON NFT. Before any future real-asset mode can be considered, the backend must have an officially supported transfer/custody path and independently re-check, immediately before locking:

- Telegram unique gift identity and collectible attributes from authoritative Telegram data;
- the user's current ownership and whether the gift is already hosted, locked, listed, deposited or used in another round;
- a unique immutable gift reference, with a database uniqueness constraint across all active locks;
- an auditable deposit/lock receipt and a matching settlement/return receipt.

A public `getUniqueGift` catalog record proves metadata only; it does not prove that a user owns a particular gift. A gift URL, username, screenshot or catalog entry is never sufficient evidence of ownership or transfer.

### Release gates

- Keep `LIVE_FINANCE_ENABLED` and gift custody movement disabled.
- Do not let TEST fixtures enter the real collectible inventory or public marketplace.
- No real Telegram gifts, TON, GRAM or other assets are accepted as stakes.
- Do not expose a wager, payout or withdrawal endpoint until legal/platform review, a supported Telegram transfer mechanism, independent security review, atomic custody/settlement, dispute handling and operational reconciliation are complete.
- The current crash engine is an outcome-verification primitive, not evidence that the game is fair in production or approved for real-asset wagering.
