# Matjari Backend — Production Hardening Changelog

Full pass over the codebase to fix critical security holes and data-integrity
bugs before real stores/users touch this. Grouped by severity.

## 🔴 Critical

- **Admin panel had no real authentication.** Every `/api/admin/*` route
  only checked that an `Authorization: Bearer` header was present — any
  string worked. Now verifies a real signed JWT with an admin role
  (`lib/auth.ts` → `verifyAdminAuth`, wired into all 5 admin routes).
- **Hardcoded admin credentials in source** (`ADMIN_PHONE`, `fac@axios`
  password, `admin-secret-key` JWT fallback). Removed. `ADMIN_PHONE`,
  `ADMIN_PASSWORD` (12+ chars), and `JWT_SECRET` (32+ chars) are now
  required env vars, validated at real server startup via
  `instrumentation.ts` + `lib/env.ts` (known placeholder values are
  explicitly rejected).
- **Transactions and RLS context were no-ops.** The app used Neon's HTTP
  driver (`neon()`) for `withTransaction()` and RLS session context — that
  driver opens a new connection per query, so `BEGIN/COMMIT/ROLLBACK` and
  session variables never actually applied. Rewrote `lib/db.ts` to use a
  real pooled WebSocket connection (`Pool`) for `withTransaction()`, and
  `lib/rls.ts` to document that store isolation is enforced at the query
  layer (`WHERE store_id = ...`), not via session RLS.
- **IDOR in `orders/[id]/status`.** Any authenticated user — including a
  client, or staff from a completely different store — could change any
  order's status by guessing its ID. Fixed to scope by `store_id` and
  restrict to manager/employee.

## 🟠 High

- **CORS allowed any origin in production** while also setting
  `Access-Control-Allow-Credentials: true`, defeating CORS entirely.
  Replaced with a strict allow-list (`ALLOWED_ORIGINS` env var, required,
  no wildcards in production).
- **Login brute-force protection was weak.** Added per-account rate
  limiting (on top of existing per-IP), generic error messages (no longer
  reveal whether a phone number is registered), removed PII from logs,
  moved to structured logging (`lib/logger.ts`).
- **Unauthenticated debug endpoint** (`/api/test`) exposing raw DB
  connectivity and error details — deleted (use `/api/health` instead).

## 🟡 Data integrity — non-atomic multi-step writes

The single biggest class of bug found: many routes ran several dependent
`INSERT`/`UPDATE`/`DELETE` statements as separate calls against the HTTP
driver, with no real transaction wrapping them (some had `sql\`BEGIN\`` /
`COMMIT` / `ROLLBACK` calls that looked like transactions but did nothing,
for the same HTTP-driver reason as above). A failure partway through any of
these could leave the database in a half-written, inconsistent state with
no rollback. All of the following now use a real pooled transaction
(`withTransaction()` in `lib/db.ts`):

- `orders/cancel` — sale reversal, stock return, stock movement log, order
  status update (highest-stakes: real money + stock)
- `order-status` (order delivery flow) — creating sales for every item,
  deducting stock across batches, logging movements, updating the order —
  **plus added real `FOR UPDATE` row locking**, which didn't exist before,
  so concurrent deliveries can no longer oversell the same stock batch
- `sales` — fixed a stale comment claiming `FOR UPDATE` protection that
  wasn't actually in the query; now genuinely locks stock rows inside the
  transaction
- `sale-edit` — sale update + stock adjustment + movement log, with
  `FOR UPDATE` locking added on the stock batch
- `sale-delete` — debt unlink + stock return + sale delete
- `debts` (POST/DELETE) and `debts/[id]` (DELETE) — debt/sale linking,
  payment cleanup
- `stock` (POST) — stock batch insert + movement log
- `stores` (POST) and `auth/manager` + `auth/manager/register` — store
  creation + manager creation + ownership link + default settings (a
  failure here previously could leave an orphaned store with no way to
  ever log into it)
- `products/[id]` (DELETE) — full cascade delete across sales, losses,
  stock movements, batches, order items
- `orders`, `orders/flat`, `orders/suborder` — order + line items creation
  and deletion
- `orders/[id]/price` — per-item price updates + order total
- `stores/[id]/settings` — store settings + order settings upsert

## 🟢 Cleanup

- Removed 36 instances across the API routes where raw `error.message`
  (potential DB schema/internal detail leakage) was returned directly in
  API responses — replaced with generic user-facing messages. Server-side
  `console.error` logging of the real message is preserved for debugging.
- Consolidated two independent, drifting implementations of `rateLimit()`
  (one in `lib/rate-limit.ts`, one duplicated in `lib/redis.ts` with a
  separate in-memory fallback Map) into a single source of truth.
- Removed unused duplicate dependencies (`bcrypt` alongside `bcryptjs`,
  `redis` alongside `ioredis`, the `crypto` npm package which duplicates a
  Node.js builtin); added `ws` (required by the new pooled Neon driver).
- Added `.env.example` documenting every required environment variable.

## ⚠️ Known limitation / left as-is (flagged, not silently changed)

- `auth/manager/route.ts` grants a 14-day **trial** plan on registration;
  `auth/manager/register/route.ts` (a separate endpoint) grants a 14-day
  **premium** plan. These appear to be two independent registration flows
  with different business logic — worth confirming which is intentional
  before launch, since it affects free-tier revenue.
- `push-token` has no ownership check on the DELETE route (any
  authenticated user can delete any push token by knowing its value).
  Low severity — device push tokens aren't practically guessable, and the
  worst case is a user stops receiving notifications, not a data/financial
  risk — left as-is given the low severity, but worth a quick fix later
  (scope the DELETE by `user_id`).

## Frontend-facing changes to be aware of

- `ALLOWED_ORIGINS` must include every real browser-based frontend origin
  or CORS will silently block those requests. Not relevant to native
  mobile app clients.
- `PUT /api/orders/[id]/status` now returns `403` for client accounts
  (previously allowed by the bug this fixes) — if any client-facing flow
  called this endpoint directly rather than `/api/orders/cancel`, it needs
  to be redirected.
- Login error messages are now generic ("invalid credentials") rather than
  distinguishing "wrong password" vs "account not found" — only matters if
  frontend logic branches on the specific error string rather than just
  displaying it.
