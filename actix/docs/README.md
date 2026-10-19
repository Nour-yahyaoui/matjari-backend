# Matjari standalone — documentation hub

A staff-oriented retail workspace: **Next.js frontend → native Actix Web API → SQLite**.
This documentation describes the standalone services in `front/` and `actix/`.
It does **not** describe or replace the original backend at the repository root.

> **Read first:** this is a new database and a separate deployment. The original
> PostgreSQL schema is unchanged. There is no fallback connection and no automatic
> migration of your old data. Customer-order APIs remain in Rust; the frontend
> exposes staff flat orders, not customer ordering.

## Choose your path

| I want to… | Read |
| --- | --- |
| Start both services and make my first sale | [Quick start](QUICKSTART.md) |
| Know what every environment variable does | [Configuration](CONFIGURATION.md) |
| Understand boundaries, request flow and trade-offs | [Architecture](ARCHITECTURE.md) |
| Understand tables, money and data integrity | [Database and accounting](DATABASE.md) |
| Operate the store, team, inventory and orders | [User workflows](WORKFLOWS.md) |
| Integrate a script or another client | [API contract](../API.md), then [API recipes](API_RECIPES.md) |
| Understand authentication and permissions | [Security model](SECURITY.md) |
| Run unit, browser and performance tests | [Testing](TESTING.md), [k6 guide](../load/README.md) |
| Deploy, back up or recover the service | [Deployment/runbook](../DEPLOYMENT.md) |
| Diagnose a failed request or recover a checkout | [Troubleshooting](TROUBLESHOOTING.md) |
| Modify the code safely | [Contributing](CONTRIBUTING.md) |
| Review evidence and unsupported features | [Verification record](../VERIFICATION.md), [scope](#scope-and-non-goals) |

## Essential conventions

| Concern | Convention |
| --- | --- |
| Rust development URL | `http://127.0.0.1:8080`; API routes begin `/api` |
| Frontend development URL | `http://localhost:3000` |
| Browser API calls | Relative `/api/...` through the frontend gateway |
| Authentication | Opaque bearer token; not a JWT and not a legacy token |
| Browser session | HttpOnly, SameSite=Strict cookie; Secure for HTTPS origins |
| Money submitted to the API | Decimal **string**, e.g. `"12.345"` |
| Money returned/stored | Integer millimes: `12345` = `12.345 TND` |
| Timestamps | Unix seconds in UTC, not JavaScript milliseconds |
| Report business days | Africa/Tunis, implemented as UTC+1 |
| Authenticated business writes | `Idempotency-Key`, unique per logical action |
| Active database | `actix/data/matjari.sqlite` in a native default run; `/data/matjari.sqlite` in Compose |

## Scope and non-goals

Implemented: store registration and staff accounts, barcode-oriented products,
batches and inventory movements, damage, FIFO checkout, receipts and voids, debts
and repayments, store switching, manual orders, reports, audit records and optional
API-only instance administration. The frontend has a minimal black-and-white theme
and responsive layouts. Keyboard-wedge USB/Bluetooth barcode scanners work without
camera permissions.

Not included: card-provider charging, tax/fiscal receipt certification, subscription
billing, partial refunds, payroll accounting, push/email integrations, camera barcode
recognition, external barcode lookup, an automatic PostgreSQL importer, a customer
shopping frontend, or a managed hosting deployment. A `card` sale records a tender
type; it does not charge a card. Gross profit is not net profit.

SQLite is a conscious single-host choice. Persistent local storage is required.
Do not deploy the API as ephemeral serverless functions or scale API replicas over
copied database files. Read the architecture and deployment guides before going live.

## Verification, not promises

[VERIFICATION.md](../VERIFICATION.md) identifies a passing application revision and
CI run. That run includes Rust, frontend, real-service Chromium and Docker tests.
Documentation-only updates are not fresh runtime benchmarks. The k6 helper has a
syntax check; no measured capacity or latency claim is implied. No test suite or
security checklist can guarantee the absence of all defects.

## Repository map

```text
actix/
  Cargo.toml / Cargo.lock   Rust package and locked dependency graph
  src/                     Native API, auth, inventory and business operations
  db.sql                   New SQLite bootstrap schema
  docs/                    This documentation hub
  API.md                   Native HTTP API reference
  DEPLOYMENT.md            Production, backup and recovery runbook
  VERIFICATION.md          Test evidence and delivery boundaries
  scripts/backup.py        SQLite online backup utility
  tests/                   Python schema and backup tests
  load/                    k6 read-only baseline and load-test guide
  Dockerfile / compose.yaml
front/
  app/                     Workspace UI and same-origin API gateway
  lib/                     Client types, checkout state machine and route allowlist
  tests/                   Frontend unit tests and container smoke test
  e2e/                     Playwright tests against a real Rust API
  Dockerfile
.github/workflows/standalone.yml
```

**Source of truth:** runtime behavior is defined by the source code and schema.
If they disagree with a guide, report the discrepancy and reproduce it with a test.
