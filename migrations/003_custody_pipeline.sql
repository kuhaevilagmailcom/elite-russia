BEGIN;
CREATE TABLE IF NOT EXISTS gift_metadata(gift TEXT PRIMARY KEY REFERENCES gifts(id),payload TEXT NOT NULL,checked BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS custody_connections(id TEXT PRIMARY KEY,owner TEXT NOT NULL,enabled BIGINT NOT NULL,rights TEXT NOT NULL,updated BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS custody_deposits(connection TEXT NOT NULL,owned_id TEXT NOT NULL,sender TEXT,slug TEXT NOT NULL,gift TEXT,status TEXT NOT NULL,payload TEXT NOT NULL,created BIGINT NOT NULL,updated BIGINT NOT NULL,PRIMARY KEY(connection,owned_id));
CREATE TABLE IF NOT EXISTS custody_assets(gift TEXT PRIMARY KEY REFERENCES gifts(id),connection TEXT NOT NULL,owned_id TEXT NOT NULL UNIQUE,sender TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('held','withdraw_pending','withdrawn','needs_review')),updated BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS custody_withdrawals(id TEXT PRIMARY KEY,gift TEXT NOT NULL REFERENCES gifts(id),"user" TEXT NOT NULL REFERENCES users(id),connection TEXT NOT NULL,owned_id TEXT NOT NULL,destination TEXT NOT NULL,idempotency TEXT NOT NULL UNIQUE,status TEXT NOT NULL CHECK(status IN('requested','submitted','uncertain','completed','failed')),transfer_stars BIGINT,created BIGINT NOT NULL,updated BIGINT NOT NULL,error TEXT);
CREATE TABLE IF NOT EXISTS custody_webhook_events(update_id BIGINT PRIMARY KEY,kind TEXT NOT NULL,created BIGINT NOT NULL);
COMMIT;
