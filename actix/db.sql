-- Matjari standalone schema, SQLite 3.38+. This is a NEW database, not an
-- in-place migration of the original PostgreSQL backend. All money is integer
-- millimes (1 TND = 1000 millimes); all timestamps are Unix seconds in UTC.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS schema_version(version INTEGER PRIMARY KEY);
INSERT OR IGNORE INTO schema_version VALUES (1);
CREATE TABLE IF NOT EXISTS stores (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 200),
 store_code TEXT NOT NULL UNIQUE, phone TEXT NOT NULL, address TEXT NOT NULL DEFAULT '',
 plan_type TEXT NOT NULL DEFAULT 'standalone' CHECK(plan_type IN ('standalone','trial','basic','premium','enterprise')),
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)), expires_at INTEGER,
 orders_enabled INTEGER NOT NULL DEFAULT 0 CHECK(orders_enabled IN (0,1)),
 delivery_fee INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee>=0), created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), full_name TEXT NOT NULL,
 phone TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('manager','employee','client')),
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)), daily_salary INTEGER NOT NULL DEFAULT 0 CHECK(daily_salary>=0),
 created_at INTEGER NOT NULL DEFAULT(unixepoch()), UNIQUE(phone,role)
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 store_id TEXT NOT NULL REFERENCES stores(id), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS products (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), name TEXT NOT NULL,
 barcode TEXT, category TEXT NOT NULL DEFAULT '', selling_price INTEGER NOT NULL CHECK(selling_price>0 AND selling_price<=999999999),
 min_stock_alert INTEGER NOT NULL DEFAULT 5 CHECK(min_stock_alert>=0), is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0,1)),
 created_at INTEGER NOT NULL DEFAULT(unixepoch()), UNIQUE(id,store_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS products_barcode ON products(store_id,barcode) WHERE barcode IS NOT NULL AND is_archived=0;
CREATE INDEX IF NOT EXISTS products_store ON products(store_id,is_archived,name);
CREATE TABLE IF NOT EXISTS stock_batches (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL, product_id TEXT NOT NULL, cost_price INTEGER NOT NULL CHECK(cost_price>=0 AND cost_price<=999999999),
 initial_quantity INTEGER NOT NULL CHECK(initial_quantity>0), current_quantity INTEGER NOT NULL CHECK(current_quantity>=0),
 supplier TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT(unixepoch()),
 UNIQUE(id,store_id), FOREIGN KEY(product_id,store_id) REFERENCES products(id,store_id)
);
CREATE INDEX IF NOT EXISTS stock_fifo ON stock_batches(store_id,product_id,created_at,id);
CREATE TABLE IF NOT EXISTS sales (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), user_id TEXT NOT NULL REFERENCES users(id),
 total_amount INTEGER NOT NULL CHECK(total_amount>0), total_cost INTEGER NOT NULL CHECK(total_cost>=0),
 delivery_fee INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee>=0), payment_method TEXT NOT NULL CHECK(payment_method IN ('cash','card','debt')), customer_name TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed','voided')),
 created_at INTEGER NOT NULL DEFAULT(unixepoch()), UNIQUE(id,store_id)
);
CREATE INDEX IF NOT EXISTS sales_store_date ON sales(store_id,created_at);
CREATE TABLE IF NOT EXISTS sale_items (
 id TEXT PRIMARY KEY, sale_id TEXT NOT NULL, store_id TEXT NOT NULL, product_id TEXT NOT NULL,
 batch_id TEXT NOT NULL, product_name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
 selling_price INTEGER NOT NULL CHECK(selling_price>0), cost_price INTEGER NOT NULL CHECK(cost_price>=0),
 FOREIGN KEY(sale_id,store_id) REFERENCES sales(id,store_id),
 FOREIGN KEY(product_id,store_id) REFERENCES products(id,store_id), FOREIGN KEY(batch_id,store_id) REFERENCES stock_batches(id,store_id)
);
CREATE TABLE IF NOT EXISTS stock_movements (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL, product_id TEXT NOT NULL, batch_id TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id), movement_type TEXT NOT NULL CHECK(movement_type IN ('restock','sale','return','loss')),
 quantity_change INTEGER NOT NULL CHECK(quantity_change<>0), cost_price INTEGER NOT NULL, reference_id TEXT, notes TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL DEFAULT(unixepoch()), FOREIGN KEY(product_id,store_id) REFERENCES products(id,store_id),
 FOREIGN KEY(batch_id,store_id) REFERENCES stock_batches(id,store_id)
);
CREATE INDEX IF NOT EXISTS movements_store_date ON stock_movements(store_id,created_at);
CREATE TABLE IF NOT EXISTS clients (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), full_name TEXT NOT NULL, phone TEXT NOT NULL,
 address TEXT NOT NULL DEFAULT '', user_id TEXT REFERENCES users(id), created_at INTEGER NOT NULL DEFAULT(unixepoch()),
 UNIQUE(id,store_id), UNIQUE(store_id,phone)
);
CREATE TABLE IF NOT EXISTS debts (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), sale_id TEXT,
 customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL DEFAULT '', total_amount INTEGER NOT NULL CHECK(total_amount>0),
 paid_amount INTEGER NOT NULL DEFAULT 0 CHECK(paid_amount>=0 AND paid_amount<=total_amount), due_date TEXT,
 notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paid','cancelled')),
 created_at INTEGER NOT NULL DEFAULT(unixepoch()), UNIQUE(id,store_id), FOREIGN KEY(sale_id,store_id) REFERENCES sales(id,store_id)
);
CREATE TABLE IF NOT EXISTS debt_payments (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL, debt_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
 amount INTEGER NOT NULL CHECK(amount>0), created_at INTEGER NOT NULL DEFAULT(unixepoch()), FOREIGN KEY(debt_id,store_id) REFERENCES debts(id,store_id)
);
CREATE TABLE IF NOT EXISTS orders (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), client_id TEXT REFERENCES users(id),
 created_by TEXT NOT NULL REFERENCES users(id), sale_id TEXT, order_type TEXT NOT NULL CHECK(order_type IN ('flat','client')),
 customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL, customer_address TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '', delivery_fee INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee>=0),
 total_amount INTEGER NOT NULL DEFAULT 0 CHECK(total_amount>=0),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','delivered','cancelled')),
 payment_status TEXT NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending','paid')),
 created_at INTEGER NOT NULL DEFAULT(unixepoch()), UNIQUE(id,store_id), FOREIGN KEY(sale_id,store_id) REFERENCES sales(id,store_id)
);
CREATE INDEX IF NOT EXISTS orders_store_date ON orders(store_id,created_at);
CREATE TABLE IF NOT EXISTS order_items (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL, order_id TEXT NOT NULL, product_id TEXT,
 product_name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), unit_price INTEGER NOT NULL DEFAULT 0 CHECK(unit_price>=0),
 FOREIGN KEY(order_id,store_id) REFERENCES orders(id,store_id), FOREIGN KEY(product_id,store_id) REFERENCES products(id,store_id)
);
CREATE TABLE IF NOT EXISTS order_status_history (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL, order_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
 status TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT(unixepoch()), FOREIGN KEY(order_id,store_id) REFERENCES orders(id,store_id)
);
CREATE TABLE IF NOT EXISTS audit_logs (
 id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), user_id TEXT NOT NULL REFERENCES users(id),
 action TEXT NOT NULL, entity_id TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX IF NOT EXISTS audit_store_date ON audit_logs(store_id,created_at);
CREATE TABLE IF NOT EXISTS request_keys (
 user_id TEXT NOT NULL REFERENCES users(id), store_id TEXT NOT NULL REFERENCES stores(id), key TEXT NOT NULL,
 fingerprint TEXT NOT NULL, response TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT(unixepoch()), PRIMARY KEY(user_id,store_id,key)
);
CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, reset_at INTEGER NOT NULL);
