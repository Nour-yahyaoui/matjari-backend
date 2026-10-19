# Standalone deployment and recovery

[Documentation hub](docs/README.md) · [Configuration reference](docs/CONFIGURATION.md) ·
[Security checklist](docs/SECURITY.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)

## Boundaries

Deploy **only** `actix/` and `front/` as two new services. No root backend files or
root PostgreSQL tables are changed. There is no fallback URL. The existing Next.js
backend remains a separate application, with its own environment and database.
This is a new database, not an automatic data migration; do not point it at a
PostgreSQL connection URL or overwrite the original `db.sql`.

## Docker Compose (one persistent server)

Requires Docker Engine and Compose v2. Docker builds require internet access to
Docker Hub, npm and crates.io. The Arena environment cannot run Docker; the images
and Compose configuration are supplied for your deployment host.

```sh
cd actix
cp .env.example .env
# Edit .env before proceeding:
# SESSION_KEY=<output of openssl rand -hex 32>
# APP_ORIGIN=http://localhost:3000  (or your exact HTTPS domain)
# ALLOW_REGISTRATION=true         (only during owner setup)
docker compose up --build -d
docker compose ps
```

Open `APP_ORIGIN`, choose **Create a store**, and create your owner account. Then
change `ALLOW_REGISTRATION=false` in `.env` and run `docker compose up -d`. Manager
accounts can create additional locations and employee accounts inside the app.
There are no default users, passwords, sample sales or seeded balances.

The frontend is bound to host loopback by default. Put a TLS reverse proxy in front
of `127.0.0.1:3000`. Set `APP_ORIGIN=https://your-store.example` without a trailing
slash and recreate the frontend after changing it. If you deliberately expose the
port on another interface, set `FRONT_BIND`; never expose an HTTP service directly
to the public internet. The API is accessible only on the Compose network, at
`http://api:8080`. It does not publish a host port. Browser code uses `/api`, never
localhost or Docker service names.

Both containers run as non-root users and drop Linux capabilities. Data lives in
the `matjari-data` named volume, independent of image/container replacement.
**Never run `docker compose down -v` on a live store** unless you intend to erase data.
For stricter operations, pin image digests in your deployment and enforce disk,
CPU/memory and log limits on the host. Keep `.env` private (`chmod 600 .env`).

## Without Docker

1. Install current stable Rust and a C compiler. `cd actix && cargo build --locked --release`.
2. Set `SESSION_KEY`, `DATABASE_PATH` and `PORT`; run the binary under a dedicated
   OS user with write access only to its private data directory.
3. In `front`, run `npm ci && npm run build`. Set `ACTIX_API_URL` to the private
   Rust URL and `APP_ORIGIN` to the public browser origin. Then run `npm start`.
4. Use systemd or your process supervisor, TLS, restart policies and health checks.

SQLite needs a **persistent local disk on a single API host**. Do not deploy this
API to ephemeral serverless functions, share the file over NFS, or run API replicas
against copied files. For horizontally scaled workloads, port the repository to
PostgreSQL first. SQLite is bundled in the binary; no database daemon is required.
The frontend may run separately (including a Node-capable hosting platform) if it
can privately reach the API. Set its project root to `front/`, not the repository
root. Existing root-project deployment settings are deliberately not modified.

## Backups

Back up daily and before upgrades, keep off-host encrypted copies, rotate retained
snapshots, and test restoration. Backups contain customers, password hashes, session
hashes and commercial data. Restrict access as carefully as the live database.
Never copy just the main SQLite file while the API is writing: committed data can
still be in `-wal`. Use SQLite's online backup API.

For a host-managed database:

```sh
python3 actix/scripts/backup.py /srv/matjari/matjari.sqlite /secure-backups/store-2026-10-19.sqlite
```

The script includes committed WAL contents, verifies integrity and foreign keys,
uses mode 0600, and refuses to overwrite an existing target or the live database.
The script is outside the application request path and never accepts browser paths.

For Compose, use the bundled SQLite CLI:

```sh
cd actix
docker compose exec api sh -c 'umask 077; sqlite3 /data/matjari.sqlite ".backup /data/snapshot.sqlite"'
docker compose exec api sqlite3 /data/snapshot.sqlite 'PRAGMA integrity_check;'
docker compose cp api:/data/snapshot.sqlite ./snapshot.sqlite
chmod 600 ./snapshot.sqlite
# Move this snapshot to encrypted off-host storage, then remove the temporary copy.
```

Use a new timestamped snapshot name each time. Do not retain unbounded backups in
the live data volume. Keep backup files out of Git.

## Restore (maintenance window)

1. Stop frontend and API; verify that no process has the database open.
2. Make an offline copy of the entire current data directory, including any WAL/SHM.
3. Validate the chosen backup with `PRAGMA integrity_check` and `foreign_key_check`.
4. Replace the main database with the snapshot using the runtime user's ownership
   and restrictive permissions. Remove stale `-wal`/`-shm` files only while stopped
   and only after preserving the original directory in step 2.
5. Delete all rows from `sessions` in the restored database. Rotate `SESSION_KEY`
   so pre-restore sessions cannot regain access.
6. Start the API, check `/api/health`, then start the frontend. Verify stock totals,
   recent sales, repayments and reports against the intended recovery timestamp.

A restore rewinds idempotency records too. Browser tabs with recovered checkouts
from AFTER the backup must not retry blindly: reconcile against your external
sales records before allowing a new attempt. Communicate the recovery window to
cashiers. SQLite replication/backups are not a substitute for reconciliation.

## Operational/security notes

- Session tokens are opaque, hashed in the database, and stored by the browser in
  an HttpOnly cookie. HTTPS origins use Secure cookies; CSRF checks require the
  exact configured origin. Restarting with a new `SESSION_KEY` signs everyone out.
- Public store registration is optional. Instance admin APIs are disabled unless
  a separate `ADMIN_KEY` of at least 32 characters is configured. Keep that API
  private; it is deliberately absent from the frontend gateway.
- Rate limits are database-backed. The API trusts its socket peer, not caller
  forwarded-IP headers. Frontend users share the gateway's per-IP auth budget;
  phone/account and user limits also apply. Add edge rate limiting for public use.
- An unfinished checkout is temporarily stored in the tab's **sessionStorage**
  (product/cart data and request key, never a password or session token). It is
  scoped to user and store and removed after a definitive result. A tab close or
  clearing browser storage can lose recovery data; inspect Sales before retrying
  from another tab/device. Do not operate concurrent registers in duplicated tabs.
- API writes are atomic and idempotent, not offline payments. No payment-provider,
  subscription billing, email, push notification, or PostgreSQL-import integration
  is included. Card is a recorded tender type. Gross profit excludes expenses/tax.
- New schema versions need explicit migrations; this initial schema is version 1.
  `CREATE TABLE IF NOT EXISTS` is bootstrap, not an upgrade migration system.
- Dependency updates, host patching, audit-log retention, backup monitoring, and
  external security testing remain ongoing responsibilities. No implementation
  can honestly guarantee the absence of all vulnerabilities.
