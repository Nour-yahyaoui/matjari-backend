# Native API contract

[Documentation hub](docs/README.md) · [Copyable API recipes](docs/API_RECIPES.md) ·
[Security and permissions](docs/SECURITY.md) · [Error troubleshooting](docs/TROUBLESHOOTING.md)

Base URL: `/api`. JSON replies contain `success`. Errors use appropriate HTTP status
codes and `{ "success": false, "error": "..." }`. All successful operations currently
return HTTP 200. List endpoints accept `page` (1-based), `limit` (1–100), and `search`
where meaningful. All reads are tenant-scoped. IDs are UUID strings.

Auth: `Authorization: Bearer <opaque-token>` (12-hour lifetime). Authenticated writes
except logout require `Idempotency-Key: <uuid>`. There is no JWT secret shared with
any other application. Passwords: 12–128 bytes, Argon2id. Tunisian phone format:
`+216XXXXXXXX`. Write monetary values as decimal **strings** (`"1.250"`); read values
as integer millimes (`1250`). Never submit floating-point monetary numbers.

## Accounts
- `POST /auth/register`: `full_name, store_name, phone, password`. Creates owner/store.
- `POST /auth/login`: `phone, password, role` (`manager`, `employee`, or API-only `client`).
- `GET /auth/validate-session`: current user and active store, no credentials.
- `POST /auth/logout`: revokes current session.
- `POST /auth/password`: `current_password, password`; revokes other sessions.

The frontend BFF keeps the token in an HttpOnly, SameSite=Strict cookie. API-only
clients keep bearer tokens themselves. No permissive CORS is enabled: browsers use
the same-origin frontend BFF, not the public Rust origin.

## Products, inventory, and sales
- `GET /products`: `products,total`; supports name/category search or exact barcode.
- `POST /products` (manager): `name, barcode?, category?, selling_price, cost_price,
  initial_quantity, min_stock_alert?`.
- `PATCH /products/:id` (manager): `name, barcode?, category?, selling_price,min_stock_alert`.
- `DELETE /products/:id`: archive a zero-stock product without deleting its history.
- `GET /stock`: active `batches,total`; `GET /stock/movements`: `movements,total`.
- `POST /stock` (manager): `product_id, quantity, cost_price, supplier?`.
- `POST /stock/damage` (manager): `batch_id, quantity, notes`.
- `GET /sales`: `sales,total`; employees see only their own sales.
- `GET /sales/:id`: `sale,items` (receipt).
- `POST /sales`: `items:[{product_id,quantity,selling_price?}], payment_method`
  (`cash|card|debt`), `customer_name?`, `customer_phone?`, `delivery_fee?`.
  Customer name is mandatory for debt sales. Response: `id,total_amount`.
- `DELETE /sales/:id` (manager): void, restore original batches, cancel unpaid debt.

Sale editing is intentionally replaced by immutable sale + void/correct. Partial
refunds and card payment processing are not implemented; `card` is a recorded
payment method, not a payment-provider integration.

## Team, customers, debts and stores (manager)
- `GET/POST /employees`: create with `full_name,phone,password,daily_salary`.
- `PATCH /employees/:id`: either `{is_active:boolean}` or
  `{full_name,daily_salary,password?}`. Password changes revoke employee sessions.
- `DELETE /employees/:id`: disable account, preserve history.
- `GET/POST /clients`: create a contact with `full_name,phone,address?` (no login).
- `GET/POST /debts`: create `customer_name,customer_phone?,total_amount,due_date?,notes?`.
- `POST /debts/:id/pay`: `amount`; overpayments and payments to closed debts rejected.
- `GET/POST /stores`: create `name,phone,address?`. Store catalogs are independent.
- `PATCH /stores/:id`: active owned store's `name,phone,address?,orders_enabled?,delivery_fee?`.
- `POST /stores/:id/switch`: changes current session's active store, returns `user`.
- `GET /audit`: paginated store audit entries (no passwords or raw session tokens).

## Orders
Customer ordering is retained **only in the API**. It is absent from the frontend
and blocked by the frontend gateway. `orders_enabled` defaults to false.
- `POST /auth/client/register`: `full_name,phone,password,store_code`; store must accept orders.
- `GET /products`: clients see their store's catalog, excluding cost prices.
- `POST /orders` (client): `customer_name,customer_phone,customer_address?,notes?,items`.
  Each item: `product_id,quantity`. Client-supplied prices are ignored.
- `POST /orders/flat` (staff): same input, optional `delivery_fee`; item `unit_price?`.
- `GET /orders`: `orders,total`, optional `order_type=flat|client`; clients see own orders.
- `GET /orders/:id`: `order,items,history`.
- `PATCH /orders/:id/price` (staff): `items:[{id,unit_price}]`, pending orders only.
- `PATCH /orders/:id/status`: `status`:
  `pending → confirmed → delivered`, or `pending|confirmed → cancelled`.
  Clients may cancel their own pending orders only.
Stock is **not reserved** by an order. Delivery requires sufficient stock and creates
one cash sale, including the delivery fee. Repeated delivery cannot deduct twice.

## Reporting
- `GET /dashboard/stats`: employee's own sales summary or manager's store summary.
- `GET /reports/daily`, `/financials/daily`, `/financials/summary`: manager summary.
- `GET /dashboard/global`: includes revenue for all stores owned by the manager.
Queries: `from=YYYY-MM-DD&to=YYYY-MM-DD`, defaults to today in Africa/Tunis.
Replies: `summary`, `inventory`, `trend` (last 7 days), `best_sellers`, plus manager
`outstanding_debt` and `losses`. Gross profit is revenue minus FIFO cost, not net
profit after taxes, salary, rent, or other expenses. Salary is team metadata only.

## Optional API-only instance administration
Set a separate random `ADMIN_KEY` of at least 32 bytes. Send `X-Admin-Key` over HTTPS.
The frontend cannot access these endpoints.
- `GET /admin/stores` (paginated).
- `PATCH /admin/stores/:id`: `is_active, plan_type, expires_at` (Unix seconds or null).
- `POST /admin/users/:id/reset-password`: `password`; revokes every user session.
This standalone edition has no subscription billing, push-notification provider,
external product lookup, customer UI, or automatic PostgreSQL data import. Original
backend routes and data remain untouched; this is not a drop-in route-for-route migration.
