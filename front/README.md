# Matjari standalone frontend

**[Complete documentation hub](../actix/docs/README.md)** ·
[Quick start](../actix/docs/QUICKSTART.md) ·
[Staff workflows](../actix/docs/WORKFLOWS.md) ·
[Troubleshooting](../actix/docs/TROUBLESHOOTING.md)

Next.js 16 frontend for the native Rust API in `../actix`. No original backend or
fallback URL is used. All browser requests use the same-origin `/api` gateway;
`ACTIX_API_URL` is a server-only setting.

## Run

```sh
cd front
npm ci
cp .env.example .env.local
# Set ACTIX_API_URL and APP_ORIGIN to match your deployment.
npm run dev
```

Run the Rust service separately using `../actix/README.md`. Open the frontend and
choose **Create a store**, then sign in as manager. This frontend has no demo data
or default credentials. Without a running API, registration and login cannot work.

```sh
npm test
npm run typecheck
npm run build
npm start
```

The black-and-white interface includes responsive navigation, a barcode-oriented
register, product and stock screens, receipts, debts, staff, store switching,
reports, audit history and settings. USB/Bluetooth keyboard-wedge scanners work
in the register barcode input; camera scanning is not implemented.

Customer order creation and customer registration are deliberately blocked by the
frontend gateway. Staff flat orders remain accessible. The Rust backend retains
its customer-order API independently.

## Verification milestone 6a

- TypeScript check: passed.
- Gateway unit tests: 4 passed.
- Optimized production build: passed.
- Built homepage: HTTP 200; anonymous session check: HTTP 401.

These initial compilation/HTTP checks are now supplemented by passing real-service
browser integration tests and Docker container smoke tests. See
`../actix/VERIFICATION.md` for the verified revision, checks and scope.

## Browser integration checks

With a stable Rust toolchain installed, run:

```sh
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright starts a real Rust API with a fresh temporary SQLite database and a
production Next.js frontend on ports 8081 and 3100. It exercises registration,
barcode checkout, receipts/voids, debt repayment, flat-order delivery, role checks,
mobile layout, and retrying a sale after the committed response was lost. It does
not call the original backend. GitHub Actions runs these tests on Linux with a
Chromium browser. HTML reports and traces are uploaded when a test fails.

The checkout bag is synchronously locked during dispatch. Uncertain results reuse
the same key and frozen payload, including after a reload in the same tab. Pending
checkout details (but no credentials) temporarily live in sessionStorage. See
`../actix/DEPLOYMENT.md` for recovery limitations and operational instructions.
