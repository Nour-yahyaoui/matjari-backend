# Contributor guide

[Documentation hub](README.md) · [Architecture](ARCHITECTURE.md) · [Testing](TESTING.md)

## Repository boundaries

The original application at the repository root is not part of this standalone
implementation. Work in `actix/`, `front/` and the standalone workflow unless an
explicit task authorizes changes elsewhere. Do not rewrite root `db.sql` to migrate
the new database. Do not add a fallback URL back to the original service.

This Arena session is associated with branch `arena/8d6436d2-matjari-backend`; work
and pushes for this session stay on that branch. General contributors should follow
the repository maintainer's branch policy for their own environment.

## Development loop

1. Read the quick start and identify which service owns the behavior.
2. Reproduce with a disposable store or isolated fixture.
3. Add/extend a failing test at the smallest appropriate layer.
4. Implement the fix in Rust business logic, frontend UI or gateway policy as appropriate.
5. Run relevant unit tests, build/type checks, and integration tests for cross-layer changes.
6. Update the API contract, configuration guide and workflow docs if behavior changed.
7. Commit a focused milestone; do not bundle runtime data, secrets or generated reports.

Use `cargo ... --locked` and `npm ci` for reproducible installs. Dependency upgrades
must update the relevant lockfile intentionally, with tests and advisory review.
Read installed Next.js guides before using version-sensitive APIs; this repository's
agent instructions explicitly require it. Keep original and standalone build roots
separate.

## Adding a native endpoint

- Put dispatch in `src/api.rs`, not a second business implementation in Next.
- Validate string lengths, IDs, dates, quantity ranges and decimal-string money.
- Apply manager/staff/client policy explicitly; never rely on a hidden UI button.
- Scope every business record lookup/update to the active store, including related IDs.
- Use bound SQL parameters. Only interpolate trusted fixed SQL fragments, not caller input.
- Put related writes and audit/idempotency effects in the same transaction.
- Preserve completed sales and batch-cost snapshots; design reversals deliberately.
- Return sanitized errors with the correct status; do not expose SQL/secrets.
- Add tests for role rejection, cross-store IDs, invalid input and rollback.

For a new frontend action, update `front/lib/gateway.mjs` only after deciding that
route belongs in the staff UI. Add policy tests showing both supported and blocked
methods. Instance-admin and customer-order creation routes remain API-only.

## Changing a write workflow

Ask these questions before merging:

- What constitutes a single logical action, and where is its request key kept?
- What happens if a connection fails before dispatch, during commit or after commit?
- Can the same action be replayed with the same key/payload without new effects?
- Can a double click, stale response, reload or another cashier change its inputs?
- What if the actor is disabled or switches store during the action?
- What are the effects of voiding, debt repayments and order delivery on inventory?
- What happens when restoring a database that predates the idempotency record?

Do not replace an uncertain action's key to make an error disappear. Non-checkout
modal retries currently preserve keys in memory, not durable browser storage;
changes in this area need explicit recovery/privacy design.

## Schema changes

`db.sql` currently bootstraps version 1. Before changing a live schema, introduce a
reviewed, explicit migration process rather than relying on `IF NOT EXISTS` to
modify existing tables. Test both fresh creation and upgrade of a realistic copy.
Back up first, verify financial totals/foreign keys, plan rollback, and document
how old clients are handled. Do not present a PostgreSQL import as supported until
its ID/state/precision mapping and reconciliation tests exist.

## Documentation checks

Run `python3 actix/scripts/check_docs.py` from the repository root. It checks local
Markdown file targets and fenced Bash/JSON syntax without executing the examples.
It skips dependencies/build outputs and does not validate remote URLs or anchor IDs.
The Python test suite also invokes it, so the standalone Rust CI job catches broken
local documentation links. Runtime claims still need real tests.

## Documentation and review checklist

- [ ] New behavior has tests and source-linked documentation.
- [ ] Existing store boundaries and financial invariants remain valid.
- [ ] No token/password/real customer data is logged or committed.
- [ ] Any new environment variable is documented with default and restart semantics.
- [ ] Frontend calls are relative, with server-only upstream configuration.
- [ ] Load claims include measured hardware/data/revision, not guesses.
- [ ] Original backend files are untouched unless separately authorized.
- [ ] Generated artifacts and runtime databases remain ignored.

Report security concerns privately to the repository maintainer using an appropriate
private channel. Do not publish credentials, a production database or exploitable
customer data in an issue to demonstrate a problem.
