PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 name TEXT NOT NULL, password_hash TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('customer','admin')), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 category TEXT NOT NULL, description TEXT NOT NULL, unit TEXT NOT NULL CHECK(unit IN ('шт','м²')),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
 csrf TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS cart_items (
 session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
 product_id INTEGER NOT NULL REFERENCES products(id),
 quantity_milli INTEGER NOT NULL CHECK(quantity_milli BETWEEN 1 AND 100000000),
 PRIMARY KEY(session_hash,product_id)
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE,
 user_id INTEGER NOT NULL REFERENCES users(id), submission_key TEXT NOT NULL,
 customer_name TEXT NOT NULL, phone TEXT NOT NULL, organization TEXT NOT NULL DEFAULT '',
 delivery TEXT NOT NULL CHECK(delivery IN ('pickup','delivery')), address TEXT NOT NULL DEFAULT '',
 comment TEXT NOT NULL DEFAULT '', consent INTEGER NOT NULL CHECK(consent=1),
 status TEXT NOT NULL CHECK(status IN ('awaiting_quote','awaiting_payment','paid','processing','completed','cancelled')),
 total_kopeks INTEGER CHECK(total_kopeks > 0), created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL, UNIQUE(user_id,submission_key)
);
CREATE INDEX IF NOT EXISTS orders_user_date ON orders(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
CREATE TABLE IF NOT EXISTS order_items (
 order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
 product_id INTEGER NOT NULL REFERENCES products(id), name TEXT NOT NULL, unit TEXT NOT NULL,
 quantity_milli INTEGER NOT NULL CHECK(quantity_milli>0),
 unit_price_kopeks INTEGER CHECK(unit_price_kopeks>0), line_total_kopeks INTEGER CHECK(line_total_kopeks>0),
 PRIMARY KEY(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS payments (
 id TEXT PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), idempotency_key TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider='local_sandbox'),
 status TEXT NOT NULL CHECK(status IN ('pending','succeeded','failed','cancelled')),
 amount_kopeks INTEGER NOT NULL CHECK(amount_kopeks>0), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(order_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS payments_order_status ON payments(order_id,status);
CREATE TABLE IF NOT EXISTS audit_log (
 id INTEGER PRIMARY KEY, actor_id INTEGER REFERENCES users(id), order_id INTEGER REFERENCES orders(id),
 event TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_attempts (bucket TEXT NOT NULL, attempted_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS auth_attempts_bucket ON auth_attempts(bucket,attempted_at);
