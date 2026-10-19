# Matjari standalone frontend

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

These are compilation and HTTP smoke checks, not a claim that every browser
workflow has been end-to-end tested. Workflow/race-condition testing and deployment
packaging are the next milestones.
