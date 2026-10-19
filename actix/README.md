# Matjari standalone API

**Start here: [complete documentation hub](docs/README.md)** — setup, configuration,
architecture, database, workflows, API examples, security, tests and troubleshooting.

A native Actix Web service. It does not call, modify, or share a database with the
original Next.js backend. `db.sql` in this folder creates a **new SQLite database**.
The repository root's PostgreSQL schema is intentionally untouched.

## Local startup

Requirements: current stable Rust toolchain, C compiler (SQLite is bundled).

```sh
cd actix
cp .env.example .env
# Set SESSION_KEY to a fresh random secret, e.g. openssl rand -hex 32
cargo run --locked
```

The server binds `0.0.0.0:8080`, initializes `data/matjari.sqlite`, and exposes
`GET /api/health`. Never use this data path for the original backend's database.
`ALLOW_REGISTRATION=true` permits owner/store sign-up. Turn it off after creating
your accounts if you do not want public store registration.

## Storage decision

SQLite WAL is suitable for a single API server with persistent local storage.
All money is stored as integer millimes (1 TND = 1000). API monetary **inputs are
strings**, e.g. `"12.345"`; monetary **outputs are integer millimes**.
Business-day reports use Africa/Tunis (UTC+1). Timestamps are Unix seconds UTC.
Use PostgreSQL instead for a multi-replica API deployment; this schema is not a
PostgreSQL migration and must not be imported into the original database.

## Checks

```sh
cargo test --locked
cargo clippy --locked --all-targets
python3 -m unittest discover -s tests -p '*_test.py' -v
```

GitHub Actions runs the Rust checks on every standalone-service change. The local
Arena environment currently has no Rust toolchain and blocks Rust download hosts;
a successful Python schema check alone is not evidence that Rust compiled.

## Transactions and accounting

Every authenticated mutation except logout requires an `Idempotency-Key` header
(16–100 alphanumeric/hyphen characters; a UUID is recommended). Reuse the same key
and unchanged request after a network failure. Keys are scoped by user and store;
a different payload with an existing key returns 409. They are retained indefinitely
so an old checkout cannot silently be replayed as a new sale.

All mutations run in `BEGIN IMMEDIATE` transactions. The user/session is revalidated
inside that transaction. Checkout allocates all cart lines from FIFO batches before
writing anything. Stock, sale items, debt creation, audit entry and the saved request
response commit together. Concurrent writers cannot oversell. Voids restore the exact
original batches; records are retained, not physically deleted. A sale with debt
repayments or a delivered-order reference cannot be voided through the sales endpoint.

Deployment, backup and restore procedures: [DEPLOYMENT.md](DEPLOYMENT.md).
Complete API contract: [API.md](API.md).
