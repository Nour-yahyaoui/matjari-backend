# Quick start: zero to a first sale

[Documentation hub](README.md) · [Configuration](CONFIGURATION.md) · [Troubleshooting](TROUBLESHOOTING.md)

## Prerequisites

For native development: current stable Rust/Cargo, a C compiler for bundled SQLite,
Node.js 22, npm, and Python 3 for the example secret bootstrap and schema/backup tests. Linux CI uses
Ubuntu 24.04. You need access to npm and crates.io to install dependencies.

For containers: Docker Engine and Compose v2. Use a persistent single-host machine;
containers do not make ephemeral storage safe for a store's database.

There are **no default accounts or seeded store records**. Do not reuse an old
backend JWT, database URL, admin credential or PostgreSQL file here.

## Option A — native development

Run these commands from the repository root. Keep the two services in separate
terminals. Neither command starts the original root application.

### Terminal 1: Rust

```sh
cd actix
cp .env.example .env
python3 - <<'PY'
from pathlib import Path
import secrets
p = Path('.env')
s = p.read_text().replace(
    'replace-with-a-random-secret-of-at-least-32-characters',
    secrets.token_hex(32),
)
p.write_text(s)
p.chmod(0o600)
PY
cargo run --locked
```

This edits the **new** `actix/.env`, generates a random session secret, and sets
restrictive file permissions. Do not commit `.env`. The default file enables public
store registration for initial setup. Cargo loads `.env` relative to the working
directory, so run the native service from `actix/`.

Check readiness in another terminal:

```sh
curl --fail http://127.0.0.1:8080/api/health
# {"success":true,"service":"matjari-actix","schema":1}
```

The service creates the parent directory and initializes the new SQLite database.
No separate database server or manual schema import is needed.

### Terminal 2: frontend

```sh
cd front
npm ci
cp .env.example .env.local
npm run dev
```

Open **http://localhost:3000**. The example `APP_ORIGIN` is exactly that origin.
If you use `http://127.0.0.1:3000` instead, change `APP_ORIGIN` to match and restart
the frontend. Same machine does not mean same origin: hostname, scheme and port
all matter.

### Create the owner

1. Choose **Create a store**.
2. Supply your name, store name and a phone in `+216XXXXXXXX` format.
3. Use a password of 12–128 bytes; never use the test passwords in source files.
4. The new owner is the store manager and is signed in automatically.
5. After creating the accounts you need, set `ALLOW_REGISTRATION=false` in
   `actix/.env` and restart Rust if you do not want public store registration.

Changing an environment file does not change an already-running process.

## Option B — Docker Compose

```sh
cd actix
cp .env.example .env
# Generate a fresh SESSION_KEY and edit .env as above.
# Set APP_ORIGIN=http://localhost:3000 for local use.
# Keep ALLOW_REGISTRATION=true only while creating the owner.
docker compose up --build -d
docker compose ps
```

Open http://localhost:3000. The frontend host port binds loopback by default. The
API is private to the Compose network and is not exposed on host port 8080.
See [DEPLOYMENT.md](../DEPLOYMENT.md) for HTTPS and remote access; do not expose
an unencrypted register to the internet.

After owner setup, disable public registration in `.env` and apply it:

```sh
docker compose up -d
```

Do **not** run `docker compose down -v` on real data: `-v` deletes the data volume.

## First business workflow

Use a test store for this walkthrough:

1. **Products → Add product**: enter a name, optional unique barcode, selling price
   `5.000`, cost `2.000`, opening quantity `10`, and a low-stock alert.
2. **Sell**: scan the barcode in the focused scan field or click its catalog card.
3. Choose **cash**, then **Complete sale**. Check the receipt and total.
4. **Products** should show 9 remaining units; **Sales** should show one completed sale.
5. **Reports** should show 5.000 TND revenue and 3.000 TND gross profit for today.
   Expenses and tax are not included in that gross profit.
6. If this was a disposable practice sale, a manager may void it from **Sales**;
   its batch stock is restored and the sale history remains marked voided.

A scanner must behave as a keyboard and normally send Enter after the barcode.
A barcode is an identifier, not a source of automatic product information.

## Production build without containers

```sh
# Terminal 1, from actix/
cargo build --locked --release
./target/release/matjari-api

# Terminal 2, from front/
npm ci
npm run build
npm start
```

The frontend is also built with Next's standalone output for its Docker image.
Do not copy only the generated `server.js` and forget its dependencies/static
assets; the supplied Dockerfile assembles the correct layout.

Before real sales, complete the deployment and backup checklist. This walkthrough
does not migrate existing customers, balances or stock from the original backend.
