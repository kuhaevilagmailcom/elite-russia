# MINION MARKET 1.0 RC — verified status

Date: 2026-11-25. Release candidate; not approved for mainnet or real custody.

| Area | State | Current evidence |
|---|---|---|
| Node/SQLite runtime | VERIFIED | `npm run check`, 74 local Node tests, `/health` and `/ready` runtime checks |
| Trading engine | SANDBOX VERIFIED | Atomic TEST purchases, listings, offers, bundles, swaps, idempotency and race tests |
| Free giveaways | SANDBOX VERIFIED | Prize lock, duplicate-entry rejection, winner transfer unit test and browser flow |
| Telegram bot | CONTRACT TESTED | Webhook, required commands, exact `/start` copy, Menu Button and deep section links; real token not available |
| Telegram auth | INTEGRATION TESTED | Signed local fixtures, expiry and replay tests; real Telegram client not run |
| Collectible metadata | ADAPTER TESTED | Official `getUniqueGift`, safe DTO/media proxy; no real token/live catalog call |
| TON Proof | SDK TESTED LOCALLY | Two real `@ton/ton` integration tests cover V4/V5R1 StateInit/address and Ed25519; external wallet/HTTPS unverified |
| PostgreSQL | IMPLEMENTED / CI COVERED | Adapter and CI service exist; target production DB not available locally |
| Docker/BotHost | IMPLEMENTED | Dependency install, `0.0.0.0:$PORT`, one web+webhook process, readiness HEALTHCHECK |
| Browser | VERIFIED LOCALLY | Chromium and WebKit at 320, 360, 375, 390, 430, 768 and 1440 px; local console/page errors and HTTP failures asserted clean |
| Real GRAM finance | DISABLED | No scanner/signer/withdrawal reconciliation; must remain disabled |
| Gift custody movement | DISABLED | Observation-only adapter; no ownership credit or transfer worker |

## First-party navigation and shopping cart (2026-11-30)
Branch proposal: main storefront shows only listings (TEST clearly labeled), with Telegram metadata accessible separately from the profile. Three primary tabs, secondary screens accessible from profile, full-page basket and favorites with stale-listing/insufficient-TEST-balance checks, and requested palette. Browser regression updated; CI pending. No financial or custody enablement.

## Final interface and local-test package (2026-11-25)
Local Manrope fonts and license, user-supplied MINION artwork and gift banner, local SVG/GRAM assets, four-section navigation, responsive home/collections/sorting, unified money display, loading/transition/feedback polish, and keyboard/backdrop/swipe sheet closing. Browser QA waits for settled animations before screenshots and checks viewport overflow, local asset MIME types, reduced motion and all primary screens. The one-click launcher explicitly starts 127.0.0.1 development mode with finance and custody gates off. Real Telegram connectivity, external wallet interaction, live finance and custody remain unverified/disabled.

Residual dependency note: `npm audit --omit=dev` reports the current upstream Zod collection-memory advisory through `@ton/ton`; npm provides no compatible automated fix. The only untrusted StateInit accepted by this service is capped at 24 KB before TON SDK parsing. Re-check before deployment.

## Proposed personal gift import and mainnet wallet connection
User-scoped read-only Telegram gift references are stored separately from tradable inventory; ownership visibility is checked on import/refresh, not continuously. Mainnet TON Proof connection is supported as a read-only configuration; supported fixed-key wallet contracts only. No live transfer, sale or balance credit. New tests added; CI and live Telegram/mainnet verification pending.

## Reference UI update
Implemented the user-supplied dark/yellow home reference with a cropped decorative mascot, live account statistics, real inventory references, working shortcuts, a separate sales view and matching navigation. VIP and wheel are not invented; existing offers and giveaways are linked. Finance and custody restrictions are unchanged. Visual/live deployment verification pending.

## Narrow viewport regression fix (2026-11-25)
Main CI run 45517181766 passed Node, TON SDK, PostgreSQL and secret checks but failed Chromium at 320px. Constrain header and navigation intrinsic widths, add overflow diagnostics and disambiguate duplicate navigation targets in browser QA. Verification pending on this branch.

### Reference banner follow-up
CI on 18425fb failed at 320px: banner right edge 354.72px. Explicit inline width and maximum width prevent min-height/aspect-ratio from expanding the banner outside its shell. Added a banner bounds regression assertion; CI pending.

## Personal gift video preview (2026-11-25)
Main CI 45539807457 succeeded. Proposed original Telegram WebM sticker playback for personal gift references with thumbnail fallback, viewport-aware playback and reduced-motion support. No ownership or custody changes. TGS rendering and live Telegram verification remain pending. New adapter test added; branch CI pending.

## Motion and navigation accessibility (2026-11-25)
Main CI 45553829890 passed after WebM preview merge. Proposed short button feedback and sheet entrance animations, reduced-motion overrides, touch hover suppression, accessible dialog title and current navigation state. Browser regression assertions added; branch CI pending. No finance or custody changes.

## Atomic bulk checkout preflight (2026-11-30)
Branch proposal: validate cart shape, unique listing IDs, versions, availability, ownership, gift locks and total TEST balance before any settlement within the existing transaction. Sync/async tests cover duplicates, stale data, insufficient funds, successful batch and idempotent retry. CI pending; no live finance or custody changes.

## Storefront and TGS revision
Previous motion PR merged after green CI. Home shows public listings/catalog, not private inventory. Local MIT Phosphor navigation icons, blue GRAM mark based on official media description (not original download), removed cropped banner image. Vendored Lottie Light 5.13.0 and bounded TGS JSON decoder enable original Telegram vector animation. Existing imports need re-check for new animation IDs. Live Telegram media and new CI pending. Financial restrictions unchanged.

Wallet proof: default Wallet V5R1 supported for mainnet and testnet, retaining state-init/address/signature matching. Added network mismatch feedback and stale connection reset. Existing private gifts refresh animation metadata in one bounded Telegram gift scan once per session. New CI and real Telegram verification pending. No transfer or payment enabled.

Profile and personal inventory redesigned into compact sections; removed cropped banner image data from stylesheet. Public storefront remains separate from private inventory. Restricted header no longer presents the internal placeholder balance as a real wallet balance. New CI pending.

## Splash and collectible appearance
PR 24 merged after successful CI. User-provided launch image optimized to WebP 320x569, served locally and displayed without cropping until initial render/error; reduced motion supported. Actual Telegram RGB backdrop and symbol thumbnail captured for both public catalog and personal gifts. Private older references upgraded using mediaVersion 3; old public catalog entries require reimport. Repeating pattern placement is approximate; no invented symbol if thumbnail missing. New automated tests and CI pending; live iOS verification still required.

## Wallet overlay regression
PR #25 merged after green CI. Fixed native dialog covering the SDK wallet picker: native sheet is closed before opening SDK and no SDK button is mounted inside it. Only verified or failed status is shown afterward. Regression tests simulate SDK modal and proof callbacks; real iOS client verification remains required. No finance/custody changes.

## MINION Premium 2.0 — design-system refactor
Baseline main f497752 passed CI 45570283222. Replaced accumulated stylesheet with a single token/component system; redesigned shell, home, inventory, sales, profile, cards, dialogs, empty states, responsive navigation. Local Phosphor additions. Preserved original gift media layers, startup image, wallet proof, backend and financial gates. Public listings remain empty until real trading is enabled. Existing official GRAM approximation retained pending asset verification. New browser tests cover compact layout and WebKit in CI; live iOS and visual screenshot review pending.

## MINION Premium 3.0 — inventory-first pass
Baseline b17ce1a7 main CI successful. Implemented grouped inventory without duplicate listed gifts, count grammar, search without rebuilding the input, sort and persisted grid/list preference, 24-card incremental display, real rarity on rechecked private refs (mediaVersion 4), compact actions and confirmation for reference removal. Detail no longer repeats card metadata; sticky sheet header, separate observed status, unavailable trading not shown as active CTA. Removed splash crop from banner, used local Phosphor gift graphic instead; removed redundant shortcuts on private screens. Wallet management separates network balance from test balance. Added fixture browser tests for 30 references; no real financial or custody changes. New CI pending; real iOS, full screenshot review, official GRAM art, advanced multi-select, charts and large-inventory benchmarking remain outstanding.

### Inventory 3.0 follow-up
Initial PR #28 CI failed at the browser test navigating from Sales to a deliberately removed shortcut; restored correct navigation through Home in QA. Added real attribute filters (collection, model, backdrop, symbol), active count, reset, and reuse of unchanged personal gift card DOM during incremental search/sort/view updates to retain Lottie instances. Browser assertions verify card identity and combined filters. CI pending; no financial changes.

## Inventory batch management
PR #28 merged: CI 45580062830 and 45580073906 successful. Added batch selection of personal references, one bounded Telegram scan for selected refs, explicit confirmation for batch removal, scoped transactional operations, accurate missing-from-list status (not proof of lost ownership), and tests for isolation, deduplication, upstream failures and confirmation. Telegram Bot API getUserGifts returns owned AND hosted gifts, so UI explicitly treats matches as observations, not proof of ownership/custody. No transfer or finance enabled. New CI pending; live Telegram tests still required.

## Inventory scale and responsive QA
Baseline main e6670391 passed CI 45585302110. Added browser boundary tests for 0, 1, 20 and 100 private reference fixtures, incremental loading, selection across search, and primary-screen screenshot capture at all seven viewport widths. Fixtures are test-only; no API limit or finance changes. New CI and manual screenshot review pending.

## Activity statistics
Baseline main 48b24cee passed CI 45604511435. Added seven-day UTC count of sold events from the existing activity response, explicitly limited to available history, no fabricated volume or prices. Added event filters and browser fixture assertions. New CI pending; no financial changes or visual acceptance claimed.

## Personal media refresh concurrency
Baseline main efb8ec2 passed CI 45614554692. Legacy media refresh now compares the original stored payload before writing after Telegram I/O and reports only actual updated rows. Added deterministic regression tests for concurrent newer verification and deletion. New CI pending; no live finance or custody changes.

## Batch refresh concurrency
PR #32 merged; PR CI 45623807000 succeeded. Batch refresh now uses atomic payload comparison and counts only successful writes, skipping concurrently changed or removed references. Added same-timestamp metadata regression test. New CI pending; no live finance or custody changes.


## Read-only TON wallet balance (2026-11-28)

CI verified on PR #36 after the wallet UI test harness was updated:
- Runs 46179306224 and 46179313530 passed on head `c6a05b5`.
- `npm ci`, `npm run check`, `npm test` (81 tests), TON SDK integration tests, PostgreSQL integration, Chromium and WebKit browser QA, Docker build, and the secrets scan passed.
- Added authenticated `GET /api/v1/wallet/balance`. It reads only the native TON balance for an already stored TON Proof connection, validates the proof timestamp, raw address, wallet chain id and RPC network, and returns exact nanoTON as a decimal string.
- The UI labels this separately as **Баланс сети TON**; the internal GRAM/TEST trading ledger remains separate. Balance lookup is read-only. No payment, transfer, deposit, withdrawal or custody operation was added.

Deployment configuration required for a live balance:
- `TON_RPC_URL`: HTTPS TON RPC endpoint.
- `TON_RPC_NETWORK`: `mainnet` or `testnet`, matching both the RPC endpoint and `TON_NETWORK`.
- `TON_API_KEY`: deployment secret when the RPC provider requires it; never put it in the URL or source.
- In TEST/demo mode the UI intentionally does not display a fabricated wallet balance. External wallet/provider verification has not been performed by CI.


## Public collectible showcase and original pattern rendering (2026-11-29)
- Added unauthenticated read-only `GET /api/v1/public/collectibles` for the verified Telegram unique-gift metadata catalog. It exposes only public catalog metadata/media URLs, never private personal gift references, ownership claims or sale availability.
- The storefront now loads that public catalog before login, so original Telegram model media, animation and backdrop metadata are not hidden behind a session.
- Replaced the hand-positioned 12-symbol backdrop approximation with a repeated alpha-mask tile sourced from the Telegram `UniqueGiftSymbol.sticker` thumbnail and tinted with the Telegram `symbol_color`; backdrop center/edge colors remain sourced from `UniqueGiftBackdropColors`.
- Browser QA adds unauthenticated endpoint coverage and a clearly TEST-only Lottie/SVG fixture to verify that the repeated symbol mask and Lottie player actually render. This is not a live Telegram/iOS visual acceptance test.
- Real TGS playback still depends on a configured Telegram Bot API token and an imported public `getUniqueGift` record with an animated model sticker; real Telegram client verification remains outstanding. No live finance, ownership credit or custody movement is enabled.

- The browser fixture also asserts that the Lottie player is unpaused and advances frames, and saves a dedicated gift-media screenshot for Chromium and WebKit.


## MINION CRASH — Telegram Collectible Gifts (2026-11-29)

- Added a versioned provably-fair crash outcome primitive for TEST rounds: SHA-256 pre-round commitment, HMAC-SHA256 outcome derivation, client seed + nonce, integer hundredths, a documented 1/101 instant-crash bucket, and a 100.00x cap.
- Added public-round and reveal DTO helpers. The public DTO does not expose the server seed or crash point; reveal verification checks both the commitment and derived result.
- Added deterministic tests for repeatability, nonce separation, tamper detection, public-secret separation and invalid inputs.
- Added `docs/CRASH_NFT_DESIGN.md` defining the Telegram Collectible Gift identity/ownership/lock/settlement gates.
- **TEST engine only:** no gift references are accepted, no assets are locked or transferred, and no stake/payout endpoint or UI is enabled. Telegram catalog metadata is not ownership proof. Live finance and custody remain disabled.
- CI for this branch is pending. No claim of production fairness, real Telegram ownership verification, real-asset staking or legal approval is made.


## MINION CRASH — first visible game screen (2026-11-29)
- Added a dedicated Crash route and bottom-navigation entry with a responsive dark/yellow game surface, animated rising multiplier graph, crash state and explicit TEST/no-stakes disclosure.
- The interactive button starts a local visual preview only. It does not create a server round, accept or lock Telegram gifts, award value, or write a fake round history.
- The page explains the existing commit/reveal verification primitive and clearly distinguishes it from this client-side animation. Telegram Collectible Gift selection and all real-asset staking remain disabled pending verified ownership, official transfer/custody path, atomic settlement, independent security and legal/platform review.
- Automated CI and browser screenshots are pending; no visual acceptance is claimed yet.


## MINION CRASH — server-backed TEST gameplay (2026-11-29)
- Added authenticated persistent crash rounds using the existing versioned SHA-256 commitment / HMAC-SHA256 outcome protocol. The server stores the secret seed and crash point privately, publishes only the commitment/client seed/nonce before the round, and reveals the secret only after the server-side crash deadline.
- Added per-user nonce counters, one-active-round enforcement, private history (last 30), current/latest round retrieval, and an authenticated verification endpoint.
- Added optional Telegram Collectible Gift selection. Restricted mode accepts only a gift reference already present in the user's private Telegram reference list; demo mode accepts only catalog metadata. The reference is snapshotted into the round history for display only. It is not an ownership proof, stake, custody lock, transfer or payout.
- Replaced the local-only animation with a server-backed round, polling, animated graph, reveal panel and browser-side WebCrypto verification of both SHA-256 commitment and HMAC result.
- The round API also supplies authoritative server timestamps; the browser estimates server-clock offset so the live multiplier curve remains aligned despite client clock drift.
- Added service/API tests for secret separation, reveal timing, nonce isolation, concurrency, user privacy, selected-gift sanitization, and invalid input; browser QA now exercises a real TEST round and client-side verification.
- **Still TEST only:** no real collectible staking, cashout, prize, payout, asset movement, or custody. Do not enable until supported Telegram transfer/custody, atomic settlement, independent security audit, legal/platform review and operational reconciliation are complete. CI and screenshot review are pending.


## Crash NFT thumbnail overflow fix (2026-11-29)
- Fixed the selected Telegram gift preview in MINION CRASH: the preview wrapper now establishes a positioned, isolated containing block, so its absolutely positioned original backdrop/pattern cannot anchor to the viewport.
- Constrained still images and TGS/Lottie/video layers to the 74px (60px narrow-screen) thumbnail while preserving contain scaling and the original Telegram background inside that tile.
- Extended Chromium/WebKit browser QA to select a collectible and assert the backdrop rectangle matches the thumbnail instead of the full viewport; capture a dedicated selected-gift screenshot.
- Verification is pending on this branch. This is a presentation-only correction; it does not change TEST asset semantics or enable wagering/custody.

## Gift video accessibility (2026-11-29)
- Track visible gift videos and pause them immediately when reduced motion is enabled; resume only visible eligible videos when disabled. Preserve still-image fallback.
- Added browser regression coverage using a controlled video element to test preference changes. CI pending; actual Telegram media playback not verified by this fixture.


## MINION MARKET 3.0 — external marketplace catalog (2026-11-30)

Integrated the Portals/MRKT/Tonnel read-only listing adapter, public catalog page, search and filters, currency-safe price handling, local favourites, gift detail sheet, external links, bounded source cache and explicit unavailable/stale states. The root route `/` and `/markets` serve the external catalog in all modes; the existing Mini App and authenticated personal inventory remain available at `/account?startapp=...`. Catalog animation uses the repository's existing vendored Lottie Light with SVG rendering and respects reduced motion.

**Verification state: CI passed on commit `6004e0c`.** `npm ci`, `npm run check`, `npm test` (including all five external-market adapter tests), TON SDK integration, PostgreSQL integration, the new catalog Playwright regression, the existing Chromium/WebKit browser suite, Docker build and secret scan all passed. Live Portals/Tonnel availability outside CI, MRKT access with a real token, real Telegram WebView behaviour and external marketplace purchases remain unverified. No purchase, transfer, balance credit, live finance or custody capability was enabled. Keep all financial/custody gates disabled.

## Unified first-party storefront (2026-11-30)
Baseline main CI 46386234913 passed. Both server entry points now serve the original MINION app for `/`, `/?startapp=market` and `/markets`. Browser regression checks the shared shell and absence of external catalog requests. Legacy external adapter code remains isolated for now; no live finance or custody changes. Branch CI pending.


## First-party storefront and centralized 1% fee (2026-11-30)
PR #43 was merged after successful CI runs 46421995356 and 46421985414. The new branch centralizes the TEST trading fee at 100 basis points, applies integer rounding down to the minimum unit, uses the same calculation for single and bundle settlement and quotes, and publishes the rate in config for preview display. The quote separates buyer total, marketplace fee and seller proceeds. Telegram/network transfers do not occur in TEST. Added sync and async regression tests. New CI pending; no real finance or custody changes.

## Public seller profiles (2026-11-30)
Implemented public seller profiles with public display name, completed sales, active listings and event-derived achievements. Gift details link to the profile. No private fields, trust ratings, fabricated registration dates or paid promotion. CI pending.
