# Troubleshooting and incident triage

[Documentation hub](README.md) · [Configuration](CONFIGURATION.md) · [Recovery runbook](../DEPLOYMENT.md)

## First five checks

1. Confirm which service you are testing: frontend, standalone Rust, or the original
   backend. Do not diagnose one using another's credentials or database.
2. Check readiness through the correct network namespace.
3. Confirm the public browser URL exactly matches `APP_ORIGIN`.
4. Record the method, endpoint, HTTP status and UTC time. Redact tokens, passwords,
   customer data and environment dumps before sharing logs.
5. For uncertain writes, preserve the original key and payload before doing anything
   that could create a second transaction.

Native API readiness:

```sh
curl --fail http://127.0.0.1:8080/api/health
```

Compose readiness/logs, from `actix/`:

```sh
docker compose ps
docker compose exec -T api curl --fail --silent http://127.0.0.1:8080/api/health
docker compose logs --tail 100 api front
```

The API is not published to the host in default Compose, so a host curl to port
8080 can fail while both containers are healthy. `localhost` inside a container
is that container, not another container or the Docker host.

## HTTP error guide

| Status | Common meaning | Safe next step |
| --- | --- | --- |
| 400 | Invalid field/body/query, missing idempotency key, bad money/date/phone | Correct a definitely rejected request; keep uncertain attempts separate |
| 401 | Missing/expired/revoked session, disabled user/store or failed credentials | Reauthenticate; recover pending checkout under same user/store |
| 403 | Role restriction, origin mismatch at gateway, disabled registration/order capability | Inspect role/configuration; do not remove safeguards as a workaround |
| 404 | Unknown/hidden record, wrong store, blocked frontend route | Confirm active store and supported API; do not expose other tenants' IDs |
| 405 | Wrong method or intentionally unsupported edit | Follow the API contract; completed sales are immutable |
| 409 | Duplicate data, reused key with different payload, stock/state/accounting conflict | Inspect business state; preserve the original key if the outcome is uncertain |
| 413 | Request body too large | Reduce payload; ordinary requests are limited to 64 KiB |
| 429 | A login/account/IP/user limit was reached | Wait for its window; lower request rate; do not brute-force or rotate sessions |
| 500 | Internal/storage failure | Check sanitized server logs, disk and schema; reconcile uncertain writes |
| 502 | Frontend gateway cannot get a valid upstream response or sanitizes a server error | Check Rust/network; retry uncertain writes with the same key/body only |
| 503 | Storage contention or service unavailable | Check contention/disk; original-key retry after recovery |

The same status can have several causes; inspect the returned `error`. A proxy or
framework can reject a request before it reaches the JSON business handler.

## Frequent symptoms

### Login works in curl but not the browser

The frontend uses a cookie, while direct Rust curl uses bearer auth. Check that
login/register is reaching `front/`'s gateway, that browser scheme/host/port match
`APP_ORIGIN`, and that Secure cookies are not being tested through HTTP. Do not
copy a direct API token into a legacy application's cookie.

### “Invalid request origin”

Use an exact origin such as `http://localhost:3000`, not a URL path or a trailing
slash. Restart the frontend after editing environment variables. Redirect alternate
public domains to the configured canonical origin. Do not change validation to
accept every incoming Origin.

### “Cannot reach the Rust service”

Check `ACTIX_API_URL` from the Next server's perspective. Native development usually
uses `http://127.0.0.1:8080`; Compose uses `http://api:8080`. An external frontend host
needs a reachable private API address and network/firewall permission. There is no
fallback server to take over when Rust is down.

### Startup fails or data seems to have disappeared

Check the actual `DATABASE_PATH`, Rust working directory, volume mount and runtime
user permissions. Starting with another relative path can initialize a second empty
database. Stop and identify both files before copying anything. Never overwrite the
original backend's database to "fix" a blank standalone store.

### “database is locked”, 503 or slow checkout

SQLite has one writer. Check for long transactions, another process holding a write
lock, overlapping imports/backups/maintenance, slow local storage, full disk, or
multiple service processes using the wrong storage setup. Increasing request load
or the busy timeout does not create additional writer capacity. Do not move the
file to NFS or create separate writable copies as a scaling fix.

### Repeated 429 during k6

One user's API budget is 600 requests per 60-second window across its sessions.
Use the supplied k6 baseline at 1–8 requests/second and log in only in setup.
Multiple VUs/tokens for the same user do not multiply that budget. Frontend users
also share the gateway peer-IP login budget. See the [load guide](../load/README.md).

### Stock differs from the visible bag

Another cashier/order delivery may have consumed stock after the product list was
loaded. Rust rechecks the entire cart. A definite rejection means refresh and
correct quantities; an uncertain outcome means inspect Sales or retry the same key,
not create a new checkout. A pending order does not reserve inventory.

### Product archive, sale void or repayment rejected

Archive requires zero stock. A void cannot run twice, restore only part of a sale,
or void a sale with repayments/delivered-order linkage through this workflow.
Repayments cannot exceed the remaining amount or apply to closed debt. Do not
work around these rules with direct SQL edits.

### Report totals or dates look wrong

Amounts returned by the API are millimes, not TND. Date boundaries are UTC+1;
JavaScript dates constructed from Unix timestamps must multiply seconds by 1000.
Voided sales are excluded. Gross profit excludes expenses/tax; the seven-day trend
is not necessarily the same range as the selected summary. Delivery fees are revenue.

### Receipt/password dialog or checkout seems “stuck”

A dialog can intentionally lock after an uncertain server/network result so its key
and payload stay unchanged. Resolve by retrying the same request after connectivity
recovers. Do not assume closing/reloading a non-checkout mutation safely preserves
its key: only the checkout bag has tab-scoped recovery persistence. Reconcile other
ambiguous mutations before submitting a fresh action.

### Page reload recovered the wrong or no checkout

Recovery is scoped to user/store and the same tab's sessionStorage. A closed/duplicated
tab, blocked storage, changed account/store, cleared browser data or database restore
can invalidate that assumption. Inspect Sales and reconcile rather than generating
a fresh sale. A new session may be needed if the old one expired.

## What to include in a support report

- Deployment revision and whether native or Docker.
- Browser, exact public origin, device/viewport and scanner mode if relevant.
- UTC time, endpoint/method/status, whether direct Rust or frontend gateway.
- Expected versus actual business outcome; whether the request key was reused.
- Redacted logs and reproduction steps on a disposable store.
- Database/disk health and recent deployment/restore history.

Never include a password, raw session/admin secret, unredacted cookie/header dump,
whole production database, or private customer details in a public issue.
