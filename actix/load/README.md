# Load-testing the standalone Rust service with k6

[Documentation hub](../docs/README.md) · [Testing strategy](../docs/TESTING.md) ·
[Rate-limit/security reference](../docs/SECURITY.md)

Use a test deployment and a **separate database**, with representative product,
stock and sales data. Never point a write/stress test at a live store. This script
reads business records only, although login/session/rate-limit bookkeeping changes.
It does not target the original backend or create users, products, stock or sales.

## 1. Prepare the service

Start the Rust API with a fresh test-only `DATABASE_PATH` and a random `SESSION_KEY`.
Create a test manager/store via the frontend or `POST /api/auth/register`; seed
representative data. Empty catalogs are useful for smoke checks, not capacity claims.
Use the Rust URL (default port 8080), **without** an `/api` suffix. Do not use the
frontend URL or the original backend's domain.

With Compose the API is private. Run the k6 container on the same network instead
of publishing the API publicly (example below).

## 2. Run

Install a current Grafana k6 release, or use its Docker image. From repository root:

```sh
export BASE_URL=http://127.0.0.1:8080
export PHONE=+21612345678  # your TEST manager's actual phone
read -r -s -p 'Test manager password: ' PASSWORD; echo
export PASSWORD

# Small correctness check first:
k6 run -e RATE=1 -e DURATION=10s actix/load/reads.js

# Baseline: 5 requests/second, total, across four authenticated routes:
k6 run -e RATE=5 -e DURATION=2m \
  --summary-export /tmp/matjari-k6-summary.json actix/load/reads.js

unset PASSWORD
```

k6 inherits shell environment by default. Do not paste real passwords/tokens into
scripts, Git, chat, or committed environment files. `TOKEN` can be supplied instead
of credentials; it must be an opaque Rust token, not a browser cookie or legacy JWT.
The script logs in once in setup and logs out its own session in teardown. A supplied
TOKEN is not revoked. Avoid `--http-debug=full`, which can expose credentials/tokens.

Docker alternative, with `actix/compose.yaml` already running and the credentials
exported on the host:

```sh
# Run from repository root. The default Compose project name defines this network.
export BASE_URL=http://api:8080
docker run --rm --network matjari-standalone_default \
  -e BASE_URL -e PHONE -e PASSWORD \
  -v "$PWD/actix/load:/scripts:ro" \
  grafana/k6:latest run -e RATE=5 -e DURATION=2m /scripts/reads.js
```

The k6 container's localhost is NOT the API container. For repeatable benchmark
records, pin your chosen k6 image version/digest rather than `latest`.

## 3. What is measured

The constant-arrival-rate scenario alternates between:
- `GET /api/products?limit=25`
- `GET /api/stock?limit=25`
- `GET /api/sales?limit=25`
- `GET /api/dashboard/stats`

There is one request per iteration. `RATE=5` means 5 total requests/second, NOT 5 VUs
or 5 requests per route. VUs scale up to maintain that schedule. Setup/teardown are
excluded from the load-tagged latency and HTTP error thresholds.

Default acceptance targets (starting hypotheses, not measured service guarantees):
- Load-phase p95 latency below 500 ms (`P95_MS` overrides).
- HTTP/business failures below 1%.
- Checks above 99% successful.
- No HTTP 429 responses and no dropped iterations.

k6 exits nonzero when a threshold fails. Inspect `http_req_duration` p95/p99,
`http_req_failed`, `business_failures`, `rate_limited`, and `dropped_iterations`.
401 points to credentials/session state; 403 to permissions; 429 to rate limits;
503 may indicate SQLite contention. Dropped iterations mean the desired load was
not sustained; inspect latency AND generator CPU before adding more VUs.

## 4. Respect the implemented limits

The API limits each user ID to **600 requests/minute**. One token is not a separate
quota: multiple sessions for the same user still share that limit. Login is limited
to 5 attempts per phone/role/minute and 120 per socket-peer IP/minute. Do not log in
inside each iteration and do not disable production safeguards to get nicer charts.

Start at RATE=1, then 3, 5, and 8 with a two-minute run each. Increase data size,
then try a soak such as `DURATION=30m` at a known sustainable rate. Above 8 RPS the
script requires `ALLOW_RATE_LIMIT_TEST=true`; at 20 RPS one user should eventually
hit 429 and the no-429 threshold should fail. That tests throttling, not raw capacity.
For legitimate higher aggregate loads, provision **distinct test users** and design
a separate multi-user scenario with a per-user budget below the limit.

Capture target-server CPU, RAM, disk I/O, database size and deployment revision next
to the k6 result (`docker stats` is a useful starting point). Run the load generator
on another machine for capacity measurements. SQLite WAL still serializes writes;
a small empty-database laptop run is not evidence of production capacity.

## 5. Separate checkout/correctness testing

Before load-testing `POST /sales`, explicitly agree on an isolated database and
stock fixture. Every logical sale needs a unique Idempotency-Key; retries of that
same sale MUST reuse both its key and exact payload. Reusing one key for all
iterations mostly benchmarks cached responses, not stock updates.

Provision enough stock, then verify after the run that completed sale quantities
match stock decreases, stock never becomes negative, and replaying selected keys
creates no additional sale. Use decimal-string monetary inputs. Plan cleanup by
discarding the test database, not by deleting production accounting records.

The existing Rust tests and Playwright suite already cover concurrent overselling,
rollback and lost-response replay correctness. k6 latency/status checks alone do
not prove these accounting invariants.

## Validation of this helper

The JavaScript passed a syntax check. k6 is not installed in the Arena workspace,
so no throughput/latency numbers are claimed here. Run it on your actual test host
and keep the result together with the exact hardware, dataset and service revision.
