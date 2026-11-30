import {MARKET_FEE_BPS} from './packages/market-fee.mjs';
// GENERATED from server.mjs
import { beta2Routes } from "./packages/beta2-routes.mjs";
import { LedgerV2 } from "./packages/database/ledger-v2.mjs";
import { rolesFromEnv, hasPermission } from "./packages/rbac.mjs";
import http from "node:http";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { AsyncMarket, verifyTelegram } from "./core-async.mjs";
import {
  PostgresRepository,
  SQLiteRepository,
  asyncMap,
} from "./packages/database/repository.mjs";
import {
  environment,
  features,
  checkAction,
  hashToken,
} from "./packages/market-safety.mjs";
import { TelegramAPI } from "./packages/telegram.mjs";
import { TelegramBotService } from "./packages/telegram-bot.mjs";
import { CustodyPipeline } from "./packages/custody/pipeline.mjs";
import { normalizedEnv } from "./packages/runtime-config.mjs";
import { createExternalMarkets } from "./packages/external-markets.mjs";
const env = normalizedEnv(),
  { mode, demo } = environment(env),
  flags = features(env, demo);
const externalMarkets = createExternalMarkets({
  portalsToken: env.PORTALS_PARTNER_TOKEN, mrktToken: env.MRKT_API_TOKEN,
});
const port = Number(env.PORT || 3000),
  host = env.BIND_HOST || "127.0.0.1",
  url = env.APP_URL || `http://localhost:${port}`;
if (!demo && !env.TELEGRAM_BOT_TOKEN)
  console.warn("Telegram authorization is not configured");
if (
  env.DATABASE_DRIVER &&
  !["postgres", "sqlite"].includes(env.DATABASE_DRIVER)
)
  throw Error("Unknown DATABASE_DRIVER");
const repo =
  env.DATABASE_DRIVER === "postgres"
    ? await PostgresRepository.open(env.DATABASE_URL)
    : await SQLiteRepository.open(
        env.DB_PATH || `./data/${demo ? "demo" : "restricted"}.sqlite`,
      );
const market = new AsyncMarket(repo, demo);
await market.initialize();
const custodyPipeline = new CustodyPipeline({market,api:env.TELEGRAM_BOT_TOKEN?new TelegramAPI(env.TELEGRAM_BOT_TOKEN):null,connectionId:env.TELEGRAM_CUSTODY_CONNECTION_ID,ownerId:env.TELEGRAM_CUSTODY_OWNER_ID,enabled:false});
const ledger = await new LedgerV2(market).initialize();
const beta2 = await beta2Routes(repo, env, demo);
// Invalidate old plaintext session tokens during upgrade; only digests remain in storage.
await market.tx(async () => {
  if (await market.get("SELECT v FROM meta WHERE k='hashed_sessions'")) return;
  await market.run("DELETE FROM sessions");
  await market.run("INSERT INTO meta VALUES ('hashed_sessions','1')");
});
const stringify = (v) =>
  JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x));
const json = (r, status, v) => {
  r.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  r.end(stringify(v));
};
async function body(q) {
  let n = 0,
    parts = [];
  for await (const c of q) {
    n += c.length;
    if (n > 65536) throw Error("Запрос слишком большой");
    parts.push(c);
  }
  const b = JSON.parse(Buffer.concat(parts).toString() || "{}");
  if (!b || typeof b !== "object" || Array.isArray(b))
    throw Error("Некорректный запрос");
  return b;
}
const rate = new Map(),
  health = {
    ledger: await ledger.reconcile(),
    telegram: { status: "NOT_CONFIGURED" },
    custody: { status: "NOT_CONFIGURED" },
    catalog: { status: "NOT_CONFIGURED" },
    ton: { status: "NOT_VERIFIED" },
    bot: { status: "NOT_CONFIGURED" },
  };
let bot = null;
const mediaCache = new Map();
let dispatchingNotifications=false;
async function dispatchNotifications(){
  if(demo||!bot||dispatchingNotifications)return;
  dispatchingNotifications=true;
  try{
    const rows=await market.all("SELECT o.*,COALESCE(t.target,'profile') AS target FROM notification_outbox o LEFT JOIN notification_targets t ON t.id=o.id WHERE o.status='pending' AND o.attempts<5 ORDER BY o.created LIMIT 20");
    for(const row of rows){
      if(!/^\d{1,20}$/.test(String(row.user))){
        await market.run("UPDATE notification_outbox SET status='skipped',attempts=attempts+1 WHERE id=?",row.id);
        continue;
      }
      try{
        await bot.sendNotification(String(row.user),row.message,url+"/?startapp="+encodeURIComponent(row.target||"profile"));
        await market.run("UPDATE notification_outbox SET status='delivered',attempts=attempts+1,delivered=? WHERE id=?",Date.now(),row.id);
      }catch{
        await market.run("UPDATE notification_outbox SET attempts=attempts+1,status=CASE WHEN attempts+1>=5 THEN 'failed' ELSE 'pending' END WHERE id=?",row.id);
      }
    }
  }finally{dispatchingNotifications=false;}
}
setInterval(()=>{dispatchNotifications().catch(()=>{});},5000).unref();
if (!demo && env.TELEGRAM_BOT_TOKEN && url.startsWith("https://")) {
  bot = new TelegramBotService({
    token: env.TELEGRAM_BOT_TOKEN,
    appUrl: url,
    webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
  });
  bot
    .configure()
    .then((result) => (health.bot = { status: "CONNECTED", ...result }))
    .catch(() => (health.bot = { status: "ERROR" }));
}
await market.db.exec(
  "CREATE TABLE IF NOT EXISTS integration_snapshots (kind TEXT PRIMARY KEY, payload TEXT NOT NULL, checked BIGINT NOT NULL)",
);
const loadSnapshot = async (k) => {
  const row = await market.get(
    "SELECT payload FROM integration_snapshots WHERE kind=?",
    k,
  );
  return row ? JSON.parse(row.payload) : [];
};
let catalog = await loadSnapshot("catalog"),
  custody = await loadSnapshot("custody");
async function snapshot(kind, items) {
  await market.run(
    "INSERT INTO integration_snapshots VALUES (?,?,?) ON CONFLICT(kind) DO UPDATE SET payload=excluded.payload,checked=excluded.checked",
    kind,
    JSON.stringify(items),
    Date.now(),
  );
}

async function maintenance() {
  try {
    if (demo && (await ledger.healthy()))
      await ledger.transaction(() => market.expire());
    await market.run("DELETE FROM sessions WHERE expires<?", Date.now());
    await market.run("DELETE FROM auth_replay WHERE expires<?", Date.now());
    health.ledger = await ledger.reconcile();
    if(!demo&&env.TELEGRAM_CUSTODY_CONNECTION_ID&&env.TELEGRAM_CUSTODY_OWNER_ID){try{const evidence=await custodyPipeline.reconcile();custody=evidence.items;await snapshot("custody",custody);health.custody={status:"OBSERVE_ONLY",checkedAt:evidence.checkedAt,items:evidence.items.length,automationEnabled:false,transferAllowed:evidence.transferAllowed};}catch(e){health.custody={status:"ERROR",reason:String(e.message||"Custody scan failed").slice(0,300),checkedAt:Date.now()};}}
  } catch {
    health.ledger = { ok: false, issues: ["Maintenance failed"] };
  }
}
setInterval(async () => {
  rate.clear();
  await maintenance();
}, 60000).unref();
async function session(q) {
  const t = (q.headers.authorization || "").replace(/^Bearer /, "");
  if (!/^[a-f0-9]{64}$/.test(t)) return null;
  return await market.get(
    "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user WHERE token=? AND expires>?",
    hashToken(t),
    Date.now(),
  );
}
async function tokenFor(u) {
  const t = randomBytes(32).toString("hex");
  await market.run(
    "INSERT INTO sessions VALUES (?,?,?)",
    hashToken(t),
    u,
    Date.now() + 86400000,
  );
  return t;
}
const adminRoles = rolesFromEnv(env);
function admin(u) {
  return demo ? u.id === "demo" : hasPermission(adminRoles.get(u.id), "*");
}
const files = {
  "/": "index.html",
  "/admin": "index.html",
  "/account": "index.html",
  "/markets": "index.html",
  "/markets.js": "markets.js",
  "/markets.css": "markets.css",
  "/market-icons.svg": "market-icons.svg",
  "/app.js": "app.js",
  "/phosphor.js":"phosphor.js",
  "/lottie-light.min.js":"lottie-light.min.js",
  "/style.css": "style.css",
  "/splash.webp":"splash.webp",
  "/gram.svg": "gram.svg",
  "/banner-gift.webp": "banner-gift.webp",
  "/fonts/manrope-cyrillic.woff2": "fonts/manrope-cyrillic.woff2",
  "/fonts/manrope-latin.woff2": "fonts/manrope-latin.woff2",
  "/minion-logo.webp": "minion-logo.webp",
  "/minion-logo.png": "minion-logo.png",
  "/beta.js": "beta.js",
};
const mime = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  svg: "image/svg+xml",
  webp:"image/webp",
  png:"image/png",
  woff2: "font/woff2",
};
let streams = 0;
let checking = false;
async function integrations() {
  if (checking) throw Error("Проверка уже выполняется");
  checking = true;
  try {
    if (demo || !env.TELEGRAM_BOT_TOKEN) return health;
    const api = new TelegramAPI(env.TELEGRAM_BOT_TOKEN);
    async function check(key, fn) {
      try {
        await fn();
        health[key] = { status: "VERIFIED", checkedAt: Date.now() };
      } catch (e) {
        health[key] = {
          status: "ERROR",
          reason: e.message,
          checkedAt: Date.now(),
        };
      }
    }
    await check("telegram", () => api.call("getMe"));
    await check("catalog", async () => {
      catalog = await api.catalog();
      await snapshot("catalog", catalog);
    });
    if (env.TELEGRAM_CUSTODY_CONNECTION_ID && env.TELEGRAM_CUSTODY_OWNER_ID)
      await check("custody", async () => {
        const evidence=await custodyPipeline.reconcile();
        custody=evidence.items;
        await snapshot("custody",custody);
        health.custody={status:"OBSERVE_ONLY",checkedAt:evidence.checkedAt,items:evidence.items.length,automationEnabled:false,transferAllowed:evidence.transferAllowed};
      });
    return health;
  } finally {
    checking = false;
  }
}
const server = http.createServer(async (q, r) => {
  r.setHeader("X-Content-Type-Options", "nosniff");
  r.setHeader("Referrer-Policy", "no-referrer");
  r.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' https://telegram.org https://unpkg.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https: wss:; frame-src https:; object-src 'none'; base-uri 'self'; form-action 'self'",
  );
  r.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  try {
    const requestUrl = new URL(q.url, "http://localhost"),
      path = requestUrl.pathname,
      method = q.method;
    if (method === "GET" && Object.hasOwn(files, path)) {
      const f = files[path];
      r.writeHead(200, { "Content-Type": mime[f.split(".").at(-1)], "Cache-Control":"no-cache" });
      return r.end(readFileSync(new URL("public/" + f, import.meta.url)));
    }
    if (method === "GET" && path === "/tonconnect-manifest.json")
      return json(r, 200, {
        url,
        name: "MINION MARKET",
        iconUrl: url + "/minion-logo.png",
        termsOfUseUrl: url + "/terms",
        privacyPolicyUrl: url + "/privacy",
      });
    if (method === "GET" && ["/terms", "/privacy"].includes(path)) {
      r.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return r.end(
        "Development preview. Real assets and payments are disabled. No financial service is offered. Production policies must be approved before launch.",
      );
    }
    if (path === "/health") {
      const ok = await ledger.healthy();
      return json(r, ok ? 200 : 503, { ok, mode });
    }
    if (path === "/ready") {
      const ledgerReady = await ledger.healthy();
      const databaseReady = Boolean(market.db);
      const ready = ledgerReady && databaseReady;
      return json(r, ready ? 200 : 503, {
        ready,
        mode,
        checks: {
          database: databaseReady ? "CONNECTED" : "ERROR",
          ledger: ledgerReady ? "READY" : "ERROR",
          telegramBot: health.bot.status,
          miniApp: url.startsWith("https://") ? "READY" : "LOCAL_ONLY",
          custody: health.custody.status,
          tonProof: health.ton.status,
          financialOperations: "DISABLED",
        },
      });
    }
    if (path === "/telegram/webhook" && method === "POST") {
      if (!bot) return json(r, 503, { error: "Telegram bot not configured" });
      if (!bot.accepts(q.headers["x-telegram-bot-api-secret-token"]))
        return json(r, 403, { error: "Invalid webhook secret" });
      const update=await body(q);
      await custodyPipeline.handleUpdate(update);
      await bot.handle(update);
      return json(r, 200, { ok: true });
    }
    if (!path.startsWith("/api/v1/"))
      return json(r, 404, { error: "Не найдено" });
    const ip = q.socket.remoteAddress;
    rate.set(ip, (rate.get(ip) || 0) + 1);
    if (rate.get(ip) > 600)
      return json(r, 429, { error: "Слишком много запросов" });
    if (path === "/api/v1/external-markets" && method === "GET")
      return json(r, 200, await externalMarkets());
    if (path === "/api/v1/config" && method === "GET")
      return json(r, 200, {
        demo,
        mode,
        flags,
        liveFinance: false,
        custody: env.TELEGRAM_CUSTODY_USERNAME || null,
        custodyAutomation: false,
        appUrl: url,
        network: env.TON_NETWORK === "mainnet" ? "mainnet" : "testnet",
        currency: env.MARKET_CURRENCY || "GRAM",
        marketFeeBps: MARKET_FEE_BPS,
        botUsername: health.bot.username || env.TELEGRAM_BOT_USERNAME || null,
        integrations: {
          telegramBot: health.bot.status,
          custody: health.custody.status,
          tonProof: health.ton.status,
        },
      });
    if (method === "GET" && path.startsWith("/api/v1/media/telegram/")) {
      if (demo || !env.TELEGRAM_BOT_TOKEN)
        return json(r, 404, { error: "Telegram media not configured" });
      const fileId = decodeURIComponent(
        path.slice("/api/v1/media/telegram/".length),
      );
      let media = mediaCache.get(fileId);
      if (!media) {
        media = await new TelegramAPI(env.TELEGRAM_BOT_TOKEN).file(fileId);
        if (mediaCache.size >= 100)
          mediaCache.delete(mediaCache.keys().next().value);
        mediaCache.set(fileId, media);
      }
      r.writeHead(200, {
        "Content-Type": media.type,
        "Cache-Control": "public, max-age=86400, immutable",
        "X-Content-Type-Options": "nosniff",
      });
      return r.end(media.body);
    }
    // Public showcase metadata is separate from per-user gift references.
    // These records are verified Telegram getUniqueGift responses, not sale listings.
    const publicSellerMatch = method === "GET" && path.match(/^\/api\/v1\/public\/sellers\/([A-Za-z0-9_-]{1,80})$/);
    if (publicSellerMatch) {
      const sellerId = publicSellerMatch[1];
      const seller = await market.get("SELECT id,name,created,photo_url FROM users WHERE id=?", sellerId);
      if (!seller) return json(r,404,{error:"Продавец не найден"});
      const listings = await market.all("SELECT g.id,g.collection,g.number,g.model,g.backdrop,g.symbol,g.art,g.price,l.version,l.created FROM gifts g JOIN listings l ON l.gift=g.id WHERE l.seller=? AND l.status='active' ORDER BY l.created DESC LIMIT 100",sellerId);
      const trades = await market.get("SELECT COUNT(DISTINCT ref) AS total FROM journal WHERE kind IN ('sale','bundle_sale') AND dst=?",sellerId+":available");
      const sold = Number(trades?.total||0);
      const achievementRows = await market.achievements(sellerId);
      const achievementTitles = {first_purchase:"Первая покупка",first_sale:"Первая продажа",collector:"Коллекционер",active_seller:"Активный продавец",trades_10:"10 сделок",trades_100:"100 сделок",early_user:"Ранний пользователь"};
      const achievements = achievementRows.map(x=>({id:x.code,title:achievementTitles[x.code]||x.code}));
      return json(r,200,{seller:{id:seller.id,name:seller.name,createdAt:seller.created||null,avatar:seller.photo_url||null},stats:{completedSales:sold,activeListings:listings.length},achievements,listings});
    }
    const publicGiftMatch = method === "GET" && path.match(/^\/api\/v1\/public\/gifts\/([A-Za-z0-9_-]{1,120})$/);
    if (publicGiftMatch) {
      const row = await market.get("SELECT g.*,l.id listing,l.price,l.version,l.seller,gm.payload metadata FROM gifts g LEFT JOIN listings l ON l.gift=g.id AND l.status='active' LEFT JOIN gift_metadata gm ON gm.gift=g.id WHERE g.id=?",publicGiftMatch[1]);
      if(!row)return json(r,404,{error:"Подарок не найден"});
      const {owner,metadata,...gift}=row;
      const floor=await market.get("SELECT MIN(l.price) AS price FROM listings l JOIN gifts g ON g.id=l.gift WHERE l.status='active' AND g.collection=?",gift.collection);
      return json(r,200,{...gift,...(metadata?JSON.parse(metadata):{}),floor:floor?.price??null});
    }
    const publicGiftAnalyticsMatch = method === "GET" && path.match(/^\/api\/v1\/public\/gifts\/([A-Za-z0-9_-]{1,120})\/analytics$/);
    if (publicGiftAnalyticsMatch) {
      const gift = await market.get("SELECT id,collection,number FROM gifts WHERE id=?", publicGiftAnalyticsMatch[1]);
      if (!gift) return json(r,404,{error:"Подарок не найден"});
      const sales = await market.all("SELECT price,created FROM activity WHERE gift=? AND type='sold' AND price IS NOT NULL ORDER BY created DESC LIMIT 100",gift.id);
      const floor = await market.get("SELECT MIN(l.price) AS price FROM listings l JOIN gifts g ON g.id=l.gift WHERE l.status='active' AND g.collection=?",gift.collection);
      const models = await market.all("SELECT g.model,MIN(l.price) AS floor FROM listings l JOIN gifts g ON g.id=l.gift WHERE l.status='active' AND g.collection=? GROUP BY g.model",gift.collection);
      const backdrops = await market.all("SELECT g.backdrop,MIN(l.price) AS floor FROM listings l JOIN gifts g ON g.id=l.gift WHERE l.status='active' AND g.collection=? GROUP BY g.backdrop",gift.collection);
      const symbols = await market.all("SELECT g.symbol,MIN(l.price) AS floor FROM listings l JOIN gifts g ON g.id=l.gift WHERE l.status='active' AND g.collection=? GROUP BY g.symbol",gift.collection);
      return json(r,200,{gift,sales,floor:floor?.price??null,models,backdrops,symbols});
    }
    if (method === "GET" && path === "/api/v1/public/collectibles") {
      const rows = await market.all(
        "SELECT payload FROM collectible_catalog ORDER BY checked DESC LIMIT 200",
      );
      const items = rows.map(({ payload }) => {
        const item = JSON.parse(payload);
        const previewFile = item.modelPreviewFile ??
          (!item.modelAnimationFile && !item.modelVideoFile ? item.modelFile : null);
        const {
          modelFile, modelPreviewFile, modelAnimationFile, modelVideoFile,
          symbolFile, ...publicItem
        } = item;
        return {
          ...publicItem,
          modelMediaUrl: previewFile
            ? `/api/v1/media/telegram/${encodeURIComponent(previewFile)}`
            : null,
          modelAnimationUrl: modelAnimationFile
            ? `/api/v1/media/telegram/${encodeURIComponent(modelAnimationFile)}`
            : null,
          modelVideoUrl: modelVideoFile
            ? `/api/v1/media/telegram/${encodeURIComponent(modelVideoFile)}`
            : null,
        };
      });
      return json(r, 200, {
        items,
        source: "Telegram metadata; not listed assets",
      });
    }
    if (
      ["/api/v1/auth", "/api/v1/auth/telegram"].includes(path) &&
      method === "POST"
    ) {
      const b = await body(q);
      if (demo && b.demo === true) {
        const id = b.account || "demo";
        if (!["demo", "seller", "buyer"].includes(id))
          throw Error("Неизвестный тестовый аккаунт");
        const user = await market.get("SELECT * FROM users WHERE id=?", id);
        return json(r, 200, { token: await tokenFor(id), user });
      }
      if (demo)
        throw Error("Telegram авторизация доступна в restricted режиме");
      const u = verifyTelegram(b.initData, env.TELEGRAM_BOT_TOKEN);
      return json(
        r,
        200,
        await market.tx(async () => {
          if (
            await market.get("SELECT 1 FROM auth_replay WHERE hash=?", u.hash)
          )
            throw Error("Повторная авторизация");
          await market.run(
            "INSERT INTO auth_replay VALUES (?,?)",
            u.hash,
            Date.now() + 330000,
          );
          await market.user(u.id, u.name,u.photoUrl);
          await market.attributeReferral(u.id,u.startParam);
          return {
            token: await tokenFor(u.id),
            user: { id: u.id, name: u.name },
          };
        }),
      );
    }
    if (method === "GET") {
      if (path === "/api/v1/stream") {
        if (streams >= 20) return json(r, 429, { error: "Stream limit" });
        streams++;
        r.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        let last = null;
        const tick = async () => {
          const v =
            (
              await market.get(
                "SELECT id FROM activity ORDER BY created DESC,rowid DESC LIMIT 1",
              )
            )?.id || "";
          if (v !== last) {
            last = v;
            r.write(
              "event: market\ndata: " + JSON.stringify({ latest: v }) + "\n\n",
            );
          } else r.write(": heartbeat\n\n");
        };
        tick();
        const timer = setInterval(tick, 5000);
        r.on("close", () => {
          clearInterval(timer);
          streams--;
        });
        return;
      }
      if (path === "/api/v1/market") return json(r, 200, await market.market());
      if (path === "/api/v1/orderbook")
        return json(
          r,
          200,
          (await market.orderbook()).map(({ buyer, ...o }) => o),
        );
      if (path === "/api/v1/bundles")
        return json(
          r,
          200,
          (await market.bundles()).map(({ seller, ...o }) => o),
        );
      if (path === "/api/v1/analytics")
        return json(r, 200, await market.analytics());
      if (path === "/api/v1/catalog")
        return json(r, 200, {
          items: catalog,
          status: health.catalog,
          checkedAt:
            (
              await market.get(
                "SELECT checked FROM integration_snapshots WHERE kind='catalog'",
              )
            )?.checked || null,
        });
      if (path === "/api/v1/activity")
        return json(
          r,
          200,
          await market.all(
            "SELECT a.*,g.collection,g.number,g.art,g.backdrop FROM activity a JOIN gifts g ON a.gift=g.id ORDER BY a.created DESC LIMIT 100",
          ),
        );
    }
    const u = await session(q);
    if (!u) return json(r, 401, { error: "Требуется авторизация" });
    if (
      method === "GET" &&
      ["/api/v1/me", "/api/v1/auth/session"].includes(path)
    )
      return json(r, 200, { user: u });
    if (await beta2({ path, method, u, q, r, json, body, admin })) return;
    if (
      ["/api/v1/logout", "/api/v1/auth/logout"].includes(path) &&
      method === "POST"
    ) {
      await market.run(
        "DELETE FROM sessions WHERE token=?",
        hashToken(q.headers.authorization.slice(7)),
      );
      return json(r, 200, { ok: true });
    }
    if (path === "/api/v1/custody/withdraw" && method === "POST") {
      const b=await body(q);
      return json(r,200,await custodyPipeline.requestWithdrawal(u.id,b.gift,b.destination,q.headers["idempotency-key"]));
    }
    if (path === "/api/v1/quote" && method === "POST") {
      checkAction(flags, "buy");
      return json(r, 200, await market.quote(u.id, await body(q)));
    }
    if (path === "/api/v1/swap-candidates" && method === "GET" && demo)
      return json(
        r,
        200,
        await market.all(
          "SELECT id,owner,collection,number,model FROM gifts WHERE owner<>? AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.gift=gifts.id AND l.status='active') AND NOT EXISTS (SELECT 1 FROM bundle_locks b WHERE b.gift=gifts.id) AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.gift=gifts.id AND o.status='active') AND NOT EXISTS (SELECT 1 FROM custody_assets ca WHERE ca.gift=gifts.id AND ca.status<>'held')",
          u.id,
        ),
      );
    if (path === "/api/v1/state" && method === "GET")
      return json(r, 200, {
        user: u,
        collectionOffers: await market.all(
          "SELECT * FROM collection_offers WHERE buyer=? ORDER BY created DESC",
          u.id,
        ),
        ownBundles: (await market.bundles())
          .filter((b) => b.seller === u.id)
          .map((b) => b.id),
        balance: await market.balance(u.id),
        inventory: await market.inventory(u.id),
        tradeStats: await (async()=>{
          const rows=await market.all("SELECT kind,src,dst,amount,ref FROM journal WHERE kind IN ('sale','bundle_sale') AND (src IN (?,?) OR dst=?)",u.id+":available",u.id+":reserved",u.id+":available");
          const bought=new Set(),sold=new Set();let volume=0n;
          for(const row of rows){
            if(row.src===u.id+":available"||row.src===u.id+":reserved")bought.add(row.ref);
            if(row.dst===u.id+":available")sold.add(row.ref);
            volume+=BigInt(row.amount);
          }
          return {bought:bought.size,sold:sold.size,volume};
        })(),
        favorites: (
          await market.all("SELECT gift FROM favorites WHERE user=?", u.id)
        ).map((x) => x.gift),
        swaps: await market.all(
          "SELECT * FROM swaps WHERE sender=? OR recipient=? ORDER BY created DESC",
          u.id,
          u.id,
        ),
        offers: await market.all(
          "SELECT o.*,g.owner,g.collection,g.number FROM offers o JOIN gifts g ON g.id=o.gift WHERE (o.buyer=? OR o.seller=?) ORDER BY o.expires DESC",
          u.id,
          u.id,
        ),
        offerRounds: await market.all("SELECT r.*,o.gift,o.buyer,o.seller AS seller,g.owner AS current_owner,g.collection,g.number FROM offer_rounds r JOIN offers o ON o.id=r.offer_id JOIN gifts g ON g.id=o.gift WHERE o.buyer=? OR o.seller=? ORDER BY r.created DESC LIMIT 100",u.id,u.id),
        subscriptions: await market.all("SELECT * FROM smart_subscriptions WHERE user=? ORDER BY created DESC",u.id),
        referral: await market.referralInfo(u.id),
        personalAnalytics: await market.personalAnalytics(u.id),
        achievements: await market.achievements(u.id),
        notifications: await market.all(
          "SELECT * FROM notifications WHERE user=? ORDER BY created DESC LIMIT 30",
          u.id,
        ),
        history: await market.all(
          "SELECT * FROM journal WHERE src IN (?,?) OR dst IN (?,?) ORDER BY created DESC LIMIT 50",
          u.id + ":available",
          u.id + ":reserved",
          u.id + ":available",
          u.id + ":reserved",
        ),
      });
    if (path.startsWith("/api/v1/admin")) {
      if (!admin(u)) return json(r, 403, { error: "Нет доступа" });
      if (path === "/api/v1/admin/integrations" && method === "POST")
        return json(r, 200, await integrations());
      if (path === "/api/v1/admin" && method === "GET")
        return json(r, 200, {
          users: await market.all("SELECT * FROM users"),
          gifts: await market.all("SELECT * FROM gifts"),
          accounts: await market.all("SELECT * FROM accounts"),
          ledger: await market.all(
            "SELECT * FROM journal ORDER BY created DESC LIMIT 100",
          ),
          tickets: await market.all("SELECT * FROM tickets"),
          listings: await market.market(),
          health: { ...health, ledger: await ledger.reconcile() },
          custody: demo ? [] : custody.map(({ sender, ...g }) => g),
          catalog,
        });
    }
    if (path.startsWith("/api/v1/action/") && method === "POST") {
      const action = path.split("/").at(-1);
      checkAction(flags, action);
      const b = await body(q);
      return json(
        r,
        200,
        await market.mutate(u.id, q.headers["idempotency-key"], action, b),
      );
    }
    return json(r, 404, { error: "Метод не найден" });
  } catch (e) {
    const msg = String(e.message || "Ошибка");
    return json(r, 400, {
      error: /SQLITE|constraint|SQL logic|UNIQUE|FOREIGN KEY/i.test(msg)
        ? "Операция отклонена базой данных"
        : msg,
    });
  }
});
server.requestTimeout = 30000;
server.headersTimeout = 15000;
server.listen(port, host, () => console.log(`MINION MARKET ${mode} → ${url}`));
