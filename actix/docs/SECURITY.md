# Security model and deployment checklist

[Documentation hub](README.md) · [Configuration](CONFIGURATION.md) · [Incident recovery](../DEPLOYMENT.md)

## Trust boundaries

The browser is untrusted. UI visibility is a convenience, not authorization. Rust
checks bearer sessions, user/store state, role and record scope independently.
The frontend gateway narrows which APIs the staff application can call, but must
not be treated as the only security boundary.

The original backend's credentials and PostgreSQL policies are not reused. There
is no wildcard CORS configuration in the new Rust service. Browser requests are
same-origin through the gateway; API-only clients authenticate directly.

## Credentials and sessions

- Passwords are Argon2 hashes with generated salts. Passwords are 12–128 bytes;
  multi-byte characters count toward the byte limit. Spaces are meaningful.
- API sessions use opaque random tokens, not client-editable identity claims.
- Session tokens are hashed with `SESSION_KEY` before database storage.
- The session table ties a token to a user, active store and expiry; lifetime is
  currently 12 hours, not a sliding/refresh-token system.
- Rust checks current user activation, store state/expiry and ownership/assignment.
- Logout removes the current session. Password change revokes the user's other
  sessions; employee password reset/disable and admin reset revoke affected sessions.
- Rotating `SESSION_KEY` invalidates existing stored token hashes. Keep backups and
  runtime secrets protected and rotate intentionally, not on every container restart.

Do not print login response bodies: direct Rust login returns the bearer token.
The frontend gateway removes that token from the browser JSON response and places
it in an HttpOnly, SameSite=Strict cookie. HTTPS configured origins use Secure.
HttpOnly prevents reading the token from JavaScript; it does not make XSS harmless.

## Authorization overview

| Capability | Manager | Employee | API-only client |
| --- | --- | --- | --- |
| View active-store catalog | Yes | Yes | Own store, cost field removed from catalog reply |
| Create/edit/archive products; intake/damage stock | Yes | No | No |
| Record sales | Yes | Yes | No |
| Inspect sales | Active store | Own sales | No |
| Void sales | Yes, subject to accounting rules | No | No |
| Manage staff, contacts, debt repayment, stores/audit | Yes | No | No |
| Staff flat-order operations | Yes | Yes | No |
| Create customer orders | Not through client-order POST | No | Own store if enabled |
| Customer order reads/cancellation | Staff operations | Staff operations | Own records; pending cancellation only |
| Financial/global reports | Yes | No; own dashboard summary only | No |
| Instance administration | Separate admin secret, not ordinary manager role | No | No |

This is the implemented coarse-grained role model, not a configurable permission
matrix. Staff inventory/product/receipt endpoints can expose operational cost data;
do not assume hiding manager profit tiles implements cashier-wide cost secrecy.
A manager's store switch is restricted to owned active, unexpired stores.

## Gateway controls

The gateway uses a fixed upstream URL and an explicit path/method allowlist. It
forwards the required authorization, JSON content type and idempotency key, not
arbitrary user-supplied destination URLs or instance-admin headers.

Mutation requests require an exact matching `Origin`. A missing or mismatched
origin returns 403; raw curl clients targeting the frontend must supply the public
origin and browser cookie correctly. Direct Rust bearer clients do not use this
browser-origin mechanism. CSRF policy is not a replacement for bearer-token security.

Request bodies are bounded at both layers. The gateway makes one upstream attempt
and does not follow redirects. Upstream failures are sanitized. Some framework or
reverse-proxy errors can occur before the normal JSON application handler.

The frontend sets content-type sniffing, referrer, permission and CSP headers.
The current CSP permits inline scripts/styles for the Next application; it is not
a strict nonce-only CSP. TLS, edge request limits, domain routing and host isolation
remain deployment responsibilities. Do not claim an independent security audit from
these headers alone.

## Rate limits

| Budget | Implementation |
| --- | --- |
| Login by phone/role | 5 attempts per 60-second window |
| Login by socket-peer IP | 120 attempts per 60-second window |
| Registration by socket-peer IP | 5 attempts per 60-second window |
| Protected API traffic by user | 600 requests per 60-second window |
| Password-change route by user | 5 attempts per 60-second window |
| Instance-admin attempts by socket-peer IP | 20 attempts per 60-second window |

These are database-backed reset-window counters, not a promise of sliding-window
fairness or a global distributed edge limit. Rust uses the connection's peer IP,
not untrusted forwarded-IP headers. Frontend users share its upstream peer-IP
budgets, while per-phone/per-user limits still distinguish them. Add edge controls
before exposing onboarding/authentication publicly. Multiple tokens for one user
do not create independent 600-request budgets.

## Data and recovery protections

Money is validated as decimal strings and calculated/stored as integers. SQL values
are bound parameters. Tenant predicates and composite foreign keys complement
transactional stock updates. Sale voids preserve history rather than deleting it.

The checkout recovery snapshot in sessionStorage contains cart data, customer name
where applicable, and the request key/payload. It does not contain a password or
bearer session token. It is sensitive commercial/personal data nevertheless: protect
shared registers, browser profiles and unattended devices. Tab closure, storage
clearing, duplicated tabs and database restores need explicit reconciliation.

Idempotency is not a license to retry with a different key. Never delete its records
as a generic space-saving operation. Audit logs are operational evidence, not an
immutable externally signed ledger or a complete before/after forensic journal.

## Go-live checklist

- [ ] Fresh independent secrets; no example/CI keys in production.
- [ ] Exact HTTPS `APP_ORIGIN`, secure proxy routing and certificate renewal.
- [ ] Private API network; no unnecessary published backend port.
- [ ] Public owner registration disabled after onboarding if not required.
- [ ] Instance administration disabled unless needed, otherwise privately reachable.
- [ ] Individual staff accounts; disabled access tested.
- [ ] Private data-directory permissions and adequate disk space.
- [ ] Online backups encrypted/off-host; restoration rehearsed.
- [ ] Logs redacted; no tokens, passwords, complete auth bodies or unredacted env dumps.
- [ ] Dependency/OS patching, monitoring and incident owner assigned.
- [ ] Tested real scanner, checkout recovery and cashier operating procedures.
- [ ] Hosting, payment and jurisdiction-specific fiscal/privacy requirements reviewed.

For a suspected compromise, restrict access, preserve logs/database evidence, take a
consistent backup, rotate affected secrets, revoke sessions and reconcile recent
financial changes. Avoid destructive "cleanup" before investigating. Passing unit,
load or browser tests does not prove the absence of vulnerabilities.
