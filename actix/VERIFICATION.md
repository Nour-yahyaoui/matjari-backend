# Standalone delivery verification

Runtime revision verified: `eabbe59076aaf45f60d1dbb846d45c9d01eaab33`.

[Passing GitHub Actions run](https://github.com/Nour-yahyaoui/matjari-backend/actions/runs/39296522506)

All four jobs passed:

| Job | Checks |
| --- | --- |
| Rust | Locked dependency build, 17 Rust tests, Clippy, 5 Python schema/backup tests |
| Frontend | Clean npm install, 9 unit tests, TypeScript and optimized Next.js build |
| Browser integration | 3 Chromium tests using a real Rust API and fresh SQLite database |
| Containers | Both Docker images built; Compose health checks passed; frontend → Rust → SQLite registration, checkout and logout smoke test passed |

Browser scenarios covered barcode checkout, receipts, void stock restoration, debt
repayment, flat-order confirmation/delivery, cookie security attributes, role
restrictions, mobile layout, customer-order creation being blocked in the frontend,
and a committed checkout whose response was deliberately lost and then recovered
after reload without creating a second sale.

The backup test keeps a live WAL database open, makes a consistent snapshot,
verifies restored contents and file permissions, and rejects overwrite attempts.
The frontend production dependency audit reported zero known vulnerabilities at
verification time. This is not a penetration test or a guarantee against all bugs.

## Delivery scope

- New standalone Rust API: `actix/`.
- New SQLite schema: `actix/db.sql`, automatically initialized on first start.
- New Next.js frontend: `front/`, black-and-white responsive interface.
- No fallback URL or calls to the original backend.
- Customer-order APIs and tables retained; frontend is staff-only with flat orders.
- Original root backend source/config/schema files remain unchanged.
- Runtime data, real secrets, browser reports and build artifacts are not committed.
- Each implementation milestone was committed and pushed on the Arena session branch.

## Before using with real sales

Deploy the isolated services using [DEPLOYMENT.md](DEPLOYMENT.md). Generate real
secrets, set the public HTTPS origin, create the owner account, disable public
registration if unnecessary, and configure private persistent storage and off-host
backups. This work does not deploy to your hosting account or migrate original data.

SQLite targets a single persistent API host, not multi-replica/serverless storage.
Keyboard-wedge barcode scanners are supported; camera/product-lookup integrations
are not included. Card is a recorded payment type, not a payment-provider connection.
There is no subscription billing, push-provider integration, partial-refund ledger,
or automatic PostgreSQL import. See [API.md](API.md) for exact supported operations.
