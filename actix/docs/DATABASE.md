# Database and accounting model

[Documentation hub](README.md) · [Architecture](ARCHITECTURE.md) · [Backup/recovery](../DEPLOYMENT.md)

## Storage rules

`actix/db.sql` bootstraps a **new SQLite** schema, version 1. It is not compatible
with the original PostgreSQL dump at the repository root. Starting the Rust service
runs this bootstrap; importing root `db.sql` is neither needed nor supported.

`CREATE TABLE IF NOT EXISTS` is not a migration engine. A future schema change
requires an explicit, versioned migration, backup, rollback plan and tests. The
current version marker must not be mistaken for an automatic upgrade mechanism.

Store files together under a private persistent directory. WAL databases may have
`matjari.sqlite-wal` and `matjari.sqlite-shm` companions. Use the online backup tool,
not a live copy of only the main file.

## Relationship overview

```mermaid
erDiagram
    stores ||--o{ users : home_store
    users ||--o{ sessions : authenticates
    stores ||--o{ sessions : active_store
    stores ||--o{ products : catalog
    products ||--o{ stock_batches : received_as
    stores ||--o{ sales : records
    sales ||--|{ sale_items : contains
    stock_batches ||--o{ sale_items : allocated_from
    stock_batches ||--o{ stock_movements : ledger
    sales ||--o{ debts : may_create
    debts ||--o{ debt_payments : repaid_by
    stores ||--o{ clients : contacts
    stores ||--o{ orders : manages
    orders ||--|{ order_items : contains
    orders ||--o{ order_status_history : tracks
    sales o|--o{ orders : delivery_sale
```

This diagram is conceptual. See SQL for actual optionality/constraints; for example,
`stores.owner_id` is an application ownership link, **not** a declared foreign key.
A manager's home store and a session's selected active owned store can differ.

## Table dictionary

| Table | Purpose / important fields |
| --- | --- |
| `schema_version` | Bootstrap version marker |
| `stores` | Owner ID, code, business details, active/expiry state, order settings |
| `users` | Manager/employee/client identity, home store, Argon2 password hash, active flag, salary metadata |
| `sessions` | Hashed opaque token, user, active store, expiry; raw tokens are not stored |
| `products` | Catalog name/barcode/category, selling price, stock alert and archive flag |
| `stock_batches` | Unit cost, initial/current quantities, supplier and receipt timestamp |
| `sales` | Sale header, actor, revenue/cost, tender, customer name, delivery fee and completed/voided state |
| `sale_items` | Per-batch allocations with immutable product-name/price/cost snapshots |
| `stock_movements` | Restock/sale/return/loss events with signed quantity and reference |
| `clients` | Store contact book; optional user link, not automatically a login |
| `debts` | Original amount, paid amount, customer, optional sale link, due date, status |
| `debt_payments` | Individual positive repayment events and actor |
| `orders` | Flat or client order header, totals, status and optional delivery sale |
| `order_items` | Catalog item, name snapshot, quantity and unit price |
| `order_status_history` | Actor and timestamp for status transitions |
| `audit_logs` | Actor, action and entity ID; not a complete before/after snapshot |
| `request_keys` | Per-user/store idempotency key, request fingerprint and saved response |
| `rate_limits` | Persistent counters and window reset times |

Phone plus role is unique across `users`, not just within a store. A single employee
identity has one home store; this is not a many-to-many staff-membership system.
Contact phone uniqueness in `clients` is per store. Active non-null product barcodes
are unique per store; archived barcodes may later be reused.

## Tenant integrity

The runtime scopes business queries by active store and checks ownership/assignment.
Composite foreign keys pair child record IDs with `store_id` for products, batches,
sales, debts and orders where declared. Connections explicitly enable foreign keys.

Not every ownership/business rule is a database constraint, and the schema does
not provide PostgreSQL row-level-security policies. Direct database writes bypass
application authorization and validation. Do not let clients access the SQLite file.
SQLite column affinity is not a substitute for the API's integer/decimal validation.

## Exact money

```text
API input:   "12.345" TND
Stored:      12345 millimes
API output:  12345
UI display:  12.345 TND
```

The monetary parser rejects binary JSON numbers, negative values, excessive decimal
places and out-of-range values. Zero is allowed only for fields whose operation
permits it, such as a cost, salary or fee. Product selling prices are positive.
The parser cap is 999,999.999 TND; sale/order totals also have explicit caps.

Use integer arithmetic in integrations and convert to decimal strings at the HTTP
boundary. Never divide by 100 (this is not a two-decimal-cent model). Never treat
the integer API response as already-denominated TND.

## FIFO cost example

Receive 2 units at 1.000 TND, then 3 at 2.000 TND. Sell 4 units at 5.000 TND:

| Calculation | Result |
| --- | --- |
| Revenue | 4 × 5.000 = 20.000 TND |
| FIFO cost | 2 × 1.000 + 2 × 2.000 = 6.000 TND |
| Gross profit | 14.000 TND |
| Remaining stock | 1 unit from the second batch |

A single cart line can create multiple `sale_items` rows, one per allocated batch.
Batch order is receipt timestamp, then insertion row ID for ties. The sale snapshots
its cost; changing a later product price does not rewrite accounting history.

A delivery fee, when present, is included in sale revenue. Gross profit is revenue
minus allocated stock cost. Losses are reported separately. Salary is metadata,
not a payroll ledger; taxes, rent, salary and other expenses are not deducted to
produce a net-profit figure.

## Lifecycle invariants

- Opening product stock creates a batch and restock movement in the same transaction.
- Stock intake creates a new cost batch, rather than rewriting old sale costs.
- Damage reduces a selected batch and records a loss; it is not a customer refund.
- Checkout allocates the complete cart before committing stock/sale/debt history.
- Batch stock cannot become negative through the supported write path.
- Product archive requires zero remaining stock and preserves historical references.
- A sale void restores its original batch quantities once. A second void is rejected.
- A sale with debt repayments or a delivered-order link cannot be voided here.
- Repayment must not exceed the remaining debt and cannot be applied to closed debt.
- Orders do not reserve stock; delivery is the point of stock deduction and sale creation.

## Read-only maintenance queries

Run on a backup or with appropriate host access. Do not copy output containing
customer details into public tickets.

```sql
PRAGMA integrity_check;
PRAGMA foreign_key_check;
SELECT version FROM schema_version;
SELECT COUNT(*) AS negative_batches FROM stock_batches WHERE current_quantity < 0;
SELECT status, COUNT(*) FROM sales GROUP BY status;
SELECT status, COUNT(*) FROM orders GROUP BY status;
SELECT COUNT(*) AS expired_sessions FROM sessions WHERE expires_at <= unixepoch();
```

These detect selected inconsistencies; they are not a complete financial reconciliation.
Do not repair financial state with ad-hoc UPDATE/DELETE statements. Preserve evidence,
back up, understand the cause, and test a corrective procedure first.

## Retention and import boundaries

Idempotency records are retained indefinitely. Deleting them makes old request keys
reusable and can turn a delayed retry into a new sale. Audit/business records also
need a deliberate retention policy, not a generic "cleanup all old rows" job.

Restoring an older snapshot also rewinds idempotency history. Reconcile any sales
made after the recovery point before retrying old browser attempts. Importing old
PostgreSQL data requires mapping IDs, roles, money precision, costs, debt balances,
order states and ownership; validate all totals on a disposable copy before cutover.
