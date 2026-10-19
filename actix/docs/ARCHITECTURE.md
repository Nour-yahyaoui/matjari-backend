# Architecture and design decisions

[Documentation hub](README.md) · [Database](DATABASE.md) · [Security](SECURITY.md)

## System boundary

```mermaid
flowchart LR
    U[Staff browser] -->|Same-origin HTTPS and HttpOnly cookie| F[Next.js frontend / gateway]
    F -->|Private HTTP or HTTPS / bearer token| A[Actix Web API]
    C[Authorized API-only client] -->|Bearer token| A
    A --> D[(SQLite on persistent local disk)]
    O[Original Next.js backend and PostgreSQL]
```

The original backend is separate: there is intentionally no edge from the new
services to it. Frontend assets do not contact `localhost` for another service;
only the Next server uses `ACTIX_API_URL`.

**BFF** means backend-for-frontend: the route at
`front/app/api/[...path]/route.ts` is a constrained same-origin gateway, not a second
business backend. Stock allocation and accounting live only in Rust.

## Request lifecycle

1. Browser code calls `/api/...` using `front/lib/client.ts`.
2. The gateway checks its route/method allowlist. Customer creation/order POSTs
   and instance-admin routes are deliberately excluded.
3. For mutations, it compares the Origin header to the configured public origin.
4. It reads the HttpOnly session cookie and forwards only the required bearer token,
   content type, idempotency key, body and query to its fixed Rust upstream.
5. Rust parses a bounded JSON body and query, then dispatches database work using
   `web::block`, keeping synchronous SQLite/Argon2 work off the async request executor.
6. The API checks session expiry, user state, active store, ownership/assignment
   and any store expiry. Limits and role checks apply to protected operations.
7. Business logic executes scoped SQL. Writes revalidate the actor inside an
   immediate transaction before changing records.
8. Rust returns JSON. The gateway removes tokens from successful login/register
   bodies and manages the browser session cookie.

Non-browser clients can call the Rust API directly, using bearer tokens. They do
not gain browser cookie/CSRF behavior and must protect tokens themselves.

## Checkout transaction

```mermaid
sequenceDiagram
    participant UI as Browser checkout
    participant BFF as Frontend gateway
    participant API as Rust API
    participant DB as SQLite
    UI->>UI: Freeze cart, prices and idempotency key
    UI->>UI: Save recovery snapshot in sessionStorage
    UI->>BFF: POST /api/sales
    BFF->>API: One upstream request
    API->>DB: BEGIN IMMEDIATE; revalidate session
    API->>DB: Look up user/store/key and request fingerprint
    alt Same key and identical request already committed
        DB-->>API: Saved response
    else New request
        API->>DB: Allocate every cart line from FIFO batches
        API->>DB: Write sale, items, stock, debt if needed, audit, response
        API->>DB: COMMIT
    end
    API-->>BFF: Success response
    BFF-->>UI: Receipt ID and exact total
    UI->>UI: Clear recovery snapshot and unlock bag
```

When the response is lost, the client does not know whether the commit happened.
It retains the same key/payload and locks edits. A retry returns the saved result
if committed, or executes the original action if it never committed. This is not a
distributed exactly-once guarantee across deleted/restored databases: preserving
idempotency records and reconciling recovery windows is essential.

## SQLite and concurrency

- A connection is opened per dispatched operation, with foreign-key enforcement
  and a five-second busy timeout.
- WAL allows useful reader/writer concurrency; **there is still only one SQLite
  writer at a time**.
- `BEGIN IMMEDIATE` serializes business writes before inventory reads/allocation.
  This favors correctness over unbounded write throughput.
- An authenticated read is not a completely write-free workload: rate-limit and
  housekeeping bookkeeping can write to SQLite.
- Native bindings bundle SQLite. There is no Redis, Neon driver, SQLx pool or
  original backend transaction dependency in this implementation.

Use persistent local storage on one API host. NFS, ephemeral functions and
multiple copied database files are not supported replication strategies.

## Source modules

| File | Responsibility |
| --- | --- |
| `actix/src/main.rs` | Process setup, HTTP adapter, shared validation/error types |
| `actix/src/api.rs` | Dispatch, actor revalidation, mutation idempotency and pagination |
| `actix/src/auth.rs` | Argon2 passwords, opaque sessions, roles and rate limits |
| `actix/src/db.rs` | Connections, schema bootstrap, result conversion and audit helper |
| `actix/src/inventory.rs` | Products, stock, FIFO sales, receipts and voids |
| `actix/src/operations.rs` | Team, clients, debt repayment, stores, reports, orders and admin |
| `front/app/page.tsx` | Staff workspace screens and workflow dialogs |
| `front/lib/checkout.mjs` | Synchronous checkout gate and uncertain-result state |
| `front/lib/gateway.mjs` | Frontend-exposed route/method policy |
| `front/lib/client.ts` | JSON client, error normalization and display formatting |

## Conscious trade-offs

| Decision | Benefit | Boundary |
| --- | --- | --- |
| Opaque database-backed sessions | Simple revocation and live account checks | Every authenticated request consults storage |
| Integer millimes | Exact three-decimal TND arithmetic | Other currency/precision needs a coordinated change |
| Immutable sale + void | Preserves history and exact stock restoration | No partial-refund workflow |
| FIFO batch allocation | Reproducible cost accounting | Not a selectable costing method |
| Explicit frontend allowlist | No arbitrary upstream proxy/admin/customer UI routes | New features must update policy and tests |
| One upstream, no write retries in gateway | Avoids blind duplicate dispatch | Caller must handle ambiguity with its original key |
| No old-database integration | Independent deployment and smaller dependency surface | Existing data requires a separately designed import |

## Extension rules

Add a new business operation in Rust first, with role/store checks and transactional
tests. Expose it through the frontend allowlist only if appropriate for staff UI.
Never put a second stock/accounting implementation in a Next route. Preserve the
money, tenancy and idempotency conventions when introducing new clients.
