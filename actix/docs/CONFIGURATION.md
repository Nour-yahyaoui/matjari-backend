# Configuration reference

[Documentation hub](README.md) · [Quick start](QUICKSTART.md)

## Where settings are read

| Mode | Location | Apply changes |
| --- | --- | --- |
| Native Rust | Process environment, plus `.env` loaded by `dotenvy` from its working directory | Restart Rust |
| Native Next.js | Process environment and Next's `.env.local` handling in `front/` | Restart the frontend; rebuild if changing build configuration |
| Docker Compose | Shell/Compose `.env` interpolation in `actix/`; only explicitly mapped variables enter containers | `docker compose up -d`; rebuild for image/source changes |

Native example files are `actix/.env.example` and `front/.env.example`. A Compose
`.env` is not automatically injected wholesale into a container. In particular,
the supplied Compose file fixes the API path/port and the frontend's private API URL.
Do not assume a variable in the host shell overrides those fixed mappings.

## Rust runtime

| Variable | Native default | Meaning |
| --- | --- | --- |
| `SESSION_KEY` | Required | At least 32 bytes by the source's length check; generate a high-entropy random secret, not a human phrase |
| `DATABASE_PATH` | `data/matjari.sqlite` | SQLite file path; relative paths resolve from Rust's working directory |
| `PORT` | `8080` | Parseable unsigned 16-bit port; server binds `0.0.0.0` |
| `ALLOW_REGISTRATION` | `true` | Only the exact string `true` enables public owner/store registration |
| `ADMIN_KEY` | Disabled | Optional separate secret; values shorter than 32 bytes are treated as disabled |
| `RUST_LOG` | env_logger behavior if unset; example uses `info` | Rust log filtering; never log credentials or raw tokens |

`SESSION_KEY` hashes session tokens with the server secret. It is **not** a JWT
signing key and is not shared with the original backend. Rotation makes stored
session hashes unusable and signs existing sessions out. Use the same secret
across restarts unless intentionally invalidating sessions.

Owner registration and customer registration differ. `ALLOW_REGISTRATION` controls
owner/store sign-up; API-only customer sign-up is controlled by the target store's
active/accepting-order state. The frontend exposes neither customer sign-up nor
customer ordering.

Session lifetime is currently fixed in code at 12 hours. Limits are also fixed in
code, not configurable through the old backend's environment variables. Unknown
legacy variables such as `DATABASE_URL`, `JWT_SECRET`, `REDIS_URL` and
`FALLBACK_API_URL` do not configure this Rust service.

## Frontend runtime

| Variable | Default | Meaning |
| --- | --- | --- |
| `ACTIX_API_URL` | `http://127.0.0.1:8080` | Server-side Rust base URL, without a trailing `/api`; browser code never reads it |
| `APP_ORIGIN` | Incoming Next request URL's origin if unset | Exact public browser origin used for mutation-origin validation and cookie Secure behavior |
| `NODE_ENV` | Set by Next's command/runtime | Production build/start versus development; do not override casually |

`APP_ORIGIN` should be explicit behind a reverse proxy, e.g. `https://store.example`.
Use no path and no trailing slash. `https://store.example`,
`http://store.example` and `https://www.store.example` are different origins.
Only the configured origin is accepted; aliases should redirect to it.

An HTTPS `APP_ORIGIN` produces Secure cookies. HTTP local development intentionally
uses non-Secure cookies. TLS termination and proxy configuration remain the host's
responsibility. Do not use a public HTTPS origin while testing through an HTTP
browser URL and then assume a missing cookie is a login bug.

Never prefix API URLs or secrets with `NEXT_PUBLIC_`. Browser-facing fetches use
relative `/api` routes; `127.0.0.1` in `ACTIX_API_URL` refers to the **Next server's
machine**, not a remote user's computer.

## Compose controls

| Setting | Compose behavior |
| --- | --- |
| `SESSION_KEY` | Required interpolation and passed to API |
| `APP_ORIGIN` | Required interpolation and passed to frontend |
| `ALLOW_REGISTRATION` | Defaults to `false` in Compose, unless the shell/`.env` supplies a value |
| `ADMIN_KEY` | Empty by default, passed to API |
| `FRONT_BIND` | Defaults to host `127.0.0.1` |
| `FRONT_PORT` | Defaults to host `3000`; frontend container still listens on `3000` |
| API database | Fixed `/data/matjari.sqlite` on named volume `matjari-data` |
| Frontend upstream | Fixed `http://api:8080` on private Compose network |
| Project name | `matjari-standalone` |

The example `.env` sets `ALLOW_REGISTRATION=true` for onboarding, overriding
Compose's safer absent-variable default. Turn it off after account creation.

## Fixed operational values

| Value | Current implementation |
| --- | --- |
| API body size | 65,536-byte payload limit; gateway also bounds streamed bodies |
| API socket request timeout | 15 seconds configured in Actix; not a guarantee that every handler finishes within 15 seconds |
| Gateway upstream timeout | 20 seconds, one dispatch attempt |
| SQLite busy timeout | 5 seconds |
| List page size | Default 25; requested `limit` clamped 1–100 |
| Report timezone | UTC+1, matching current Africa/Tunis business time |
| Monetary input precision | Up to 3 decimal places; inputs must be strings |
| Monetary parser maximum | 999,999.999 TND for an individual parsed amount; checkout/order total also capped |

## Secret-handling checklist

- Generate independent session and optional instance-admin keys.
- Do not reuse CI/test fixture secrets from the repository.
- Restrict `.env` and backups to their owner; keep them out of Git and images.
- Disable shell tracing before working with passwords/tokens.
- Keep `ADMIN_KEY` out of the frontend and client bundles.
- Do not paste `docker compose config` output into tickets without redaction: it
  can contain interpolated secret values. Use `docker compose config --quiet` for validation.
- Rotate a compromised secret and invalidate affected sessions; see the runbook.
