# Testing strategy and commands

[Documentation hub](README.md) · [Verification record](../VERIFICATION.md) · [k6 guide](../load/README.md)

## Layers and what they prove

| Layer | Location | Purpose | Does not prove |
| --- | --- | --- | --- |
| Rust tests | `actix/src/tests.rs` | Native dispatch, auth/store isolation, stock/accounting transactions, replay and order rules | Real browser behavior or infrastructure capacity |
| Python tests | `actix/tests/` | SQLite bootstrap/constraints and online backup contents/permissions | Rust compilation |
| Frontend unit tests | `front/tests/*.test.mjs` | Gateway route/origin policy and checkout state-machine behavior | Complete React interaction or server performance |
| Browser tests | `front/e2e/workspace.spec.ts` | Chromium UI against a real Rust API and fresh SQLite database | Every possible device, workflow and payment integration |
| Container smoke | `front/tests/container-smoke.mjs` | Built images, health, service networking, register/sell/logout boundary | A live-host disaster-recovery rehearsal |
| Documentation checks | `actix/scripts/check_docs.py` | Relative file links and shell/JSON fence syntax | External links, anchor validity, execution of examples |
| k6 | `actix/load/reads.js` | Configurable authenticated read traffic, latency/error thresholds | Accounting correctness or measured capacity until run on your host |

## Local checks

From the repository root:

```sh
(cd actix && cargo test --locked)
(cd actix && cargo clippy --locked --all-targets)
python3 -m unittest discover -s actix/tests -p '*_test.py' -v
python3 actix/scripts/check_docs.py

(cd front && npm ci)
(cd front && npm test)
(cd front && npm run build)
(cd front && npm run typecheck)
```

A successful optimized Next.js build includes TypeScript validation. A standalone
`typecheck` after generated Next files have been removed may require a build first.
Do not run the original root project's npm commands as a substitute for `front/`.

## Browser integration

Requirements: Rust/C compiler, Node 22, and Playwright's Chromium dependencies.
Run from `front/`:

```sh
npm ci
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
```

The test configuration starts Rust on **8081** and production Next on **3100**.
Both ports must be free; it deliberately does not reuse existing servers. The
Rust test database defaults to a process-specific file under `/tmp`. You can set
`E2E_DATABASE_PATH` to a dedicated disposable path, but **never** a live database.
The fixed test key/passwords in fixtures are not production credentials.

Tests run serially with one worker and zero retries. Reports go to
`front/playwright-report/`; failure traces/screenshots go to `front/test-results/`.
These directories are ignored and must not be committed, especially if a local
experiment used real data. Show a saved trace using:

```sh
npx playwright show-trace path/to/trace.zip
```

The three verified browser scenarios cover:
1. Owner setup, barcode sale, receipt, void, debt repayment and flat-order delivery.
2. A committed sale whose response is lost, then reload/retry without duplication.
3. Employee restrictions and a mobile viewport without page-wide overflow.

## CI

`.github/workflows/standalone.yml` has Rust, frontend, browser-integration and
container jobs. It runs for matching changes under `actix/`, `front/` and its own
workflow path, plus manual dispatch. Rust uses the checked-in Cargo lockfile;
frontend uses `npm ci`. Containers and browser jobs depend on successful Rust and
frontend jobs. The workflow's concurrency policy cancels superseded runs in its group.

The historical passing revision and CI link in [VERIFICATION.md](../VERIFICATION.md)
are evidence for that revision, not an automatic assertion about later edits.
Documentation-only commits may intentionally skip CI; do not report that as a new
runtime test pass. Review current GitHub checks before deploying a code change.

## Performance testing

Use a separate, realistically populated dataset. Start with:

```sh
# After exporting test BASE_URL / PHONE / PASSWORD as described in the load guide:
k6 run -e RATE=1 -e DURATION=10s actix/load/reads.js
k6 run -e RATE=5 -e DURATION=2m actix/load/reads.js
```

The script makes one authenticated read per iteration and logs in once. The
600-request/user/minute budget applies across tokens; 429 at excessive one-user
load is expected protection, not automatically a slow database. The 500 ms p95
threshold is a starting acceptance hypothesis, not a published benchmark.

For checkout load, create an explicitly approved disposable fixture, sufficient
stock, distinct per-logical-sale keys, and post-run ledger/inventory reconciliation.
A 200 response alone cannot prove absence of duplicate sales or negative stock.

## Manual acceptance before real use

- Test the actual scanner and its Enter suffix.
- Confirm the selected store, price formatting, timezone and printed receipt.
- Test the real HTTPS origin and cookie behavior through your reverse proxy.
- Simulate a dropped connection after checkout submission and reconcile its result.
- Disable an employee and verify existing access is revoked.
- Verify distinct stores cannot read/update each other's stock by guessed IDs.
- Take an online backup and restore it in an isolated environment.
- Confirm staff understand card-provider and fiscal/tax functionality are external.
