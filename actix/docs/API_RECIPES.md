# API recipes: a reproducible test-store walkthrough

[Documentation hub](README.md) · [Complete endpoint contract](../API.md)

These Bash examples target the **Rust API directly**, not the frontend gateway.
Use a disposable test store/database. They create real stock, sales, debts and orders.
Requirements: Bash, curl with `--fail-with-body`, jq, Python 3 and a running API.
Create the manager first using the quick start. Never run mutation examples against
production just to see whether they work.

## 1. Set up a private working directory and log in

Run the sections in the same Bash session. Use your test account's real phone.
Do not enable shell tracing or HTTP-debug logging.

```bash
set -euo pipefail
set +x
umask 077
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"; unset PASSWORD TOKEN LOGIN' EXIT
BASE=http://127.0.0.1:8080
PHONE=+21612345678
read -r -s -p 'Test manager password: ' PASSWORD; echo

LOGIN=$(jq -n --arg phone "$PHONE" --arg password "$PASSWORD" \
  '{phone:$phone,password:$password,role:"manager"}' |
  curl --silent --show-error --fail-with-body \
    -H 'Content-Type: application/json' --data-binary @- "$BASE/api/auth/login")
TOKEN=$(printf '%s' "$LOGIN" | jq -er '.token')
unset LOGIN PASSWORD
printf 'Authorization: Bearer %s\nContent-Type: application/json\n' "$TOKEN" > "$WORK/headers"
unset TOKEN

# Auth goes through a private header file, not a literal bearer token in curl's args.
curl --silent --show-error --fail-with-body \
  --header "@$WORK/headers" "$BASE/api/auth/validate-session" | jq

new_key() { python3 -c 'import uuid; print(uuid.uuid4())'; }
```

Tokens expire after 12 hours. A legacy JWT or browser cookie is not interchangeable
with the opaque bearer token. Logging in repeatedly will hit authentication limits.
If a command fails under `set -e`, review its status and reconcile before restarting
this entire mutation walkthrough.

## 2. Create a product with opening stock

```bash
PRODUCT_KEY=$(new_key)
BARCODE="DOC-$(new_key)"
jq -n --arg barcode "$BARCODE" '{
  name:"Documentation coffee",barcode:$barcode,category:"Essentials",
  selling_price:"5.000",cost_price:"2.000",
  initial_quantity:10,min_stock_alert:2
}' > "$WORK/product.json"

curl --silent --show-error --fail-with-body \
  --header "@$WORK/headers" -H "Idempotency-Key: $PRODUCT_KEY" \
  --data-binary "@$WORK/product.json" "$BASE/api/products" > "$WORK/product-response.json"
PRODUCT_ID=$(jq -er '.id' "$WORK/product-response.json")

curl --silent --show-error --fail-with-body --header "@$WORK/headers" \
  --get --data-urlencode "search=$BARCODE" "$BASE/api/products" | jq
```

Expect `current_stock: 10`, `selling_price: 5000`, and `latest_cost_price: 2000`.
Those prices are **millimes**. Sending `5.000` as a JSON number instead of the
string `"5.000"` is invalid for monetary input.

## 3. Sell two units with replay protection

```bash
SALE_KEY=$(new_key)
jq -n --arg product "$PRODUCT_ID" '{
  items:[{product_id:$product,quantity:2,selling_price:"5.000"}],
  payment_method:"cash"
}' > "$WORK/sale.json"

curl --silent --show-error --fail-with-body \
  --header "@$WORK/headers" -H "Idempotency-Key: $SALE_KEY" \
  --data-binary "@$WORK/sale.json" "$BASE/api/sales" > "$WORK/sale-response.json"
SALE_ID=$(jq -er '.id' "$WORK/sale-response.json")
jq '{success,id,total_amount}' "$WORK/sale-response.json"
```

Expect `total_amount: 10000` (10.000 TND). Product stock should now be 8.
To demonstrate replay, repeat the **same request**, with the **same key/body**:

```bash
curl --silent --show-error --fail-with-body \
  --header "@$WORK/headers" -H "Idempotency-Key: $SALE_KEY" \
  --data-binary "@$WORK/sale.json" "$BASE/api/sales" | jq

curl --silent --show-error --fail-with-body --header "@$WORK/headers" \
  "$BASE/api/sales/$SALE_ID" | jq
```

The receipt ID stays the same and stock remains 8, not 6. Changing quantity while
reusing `SALE_KEY` returns 409. Changing the key creates a distinct logical sale;
it is not a safe response to an ambiguous network failure.

## 4. Void that eligible practice sale

```bash
VOID_KEY=$(new_key)
curl --silent --show-error --fail-with-body -X DELETE \
  --header "@$WORK/headers" -H "Idempotency-Key: $VOID_KEY" \
  --data '{}' "$BASE/api/sales/$SALE_ID" | jq
```

Stock returns to 10 and the sale remains as voided. A second independent void is
rejected. A sale with debt repayments or a delivered-order link cannot be voided
through this endpoint. Archive is not a way to erase accounting history.

## 5. Create and repay a standalone practice debt

Use standalone debt only for an obligation not already created by a debt sale.

```bash
DEBT_KEY=$(new_key)
curl --silent --show-error --fail-with-body \
  --header "@$WORK/headers" -H "Idempotency-Key: $DEBT_KEY" \
  --data '{"customer_name":"Documentation customer","total_amount":"3.500","notes":"Disposable test balance"}' \
  "$BASE/api/debts" > "$WORK/debt-response.json"
DEBT_ID=$(jq -er '.id' "$WORK/debt-response.json")

PAY_KEY=$(new_key)
curl --silent --show-error --fail-with-body \
  --header "@$WORK/headers" -H "Idempotency-Key: $PAY_KEY" \
  --data '{"amount":"3.500"}' "$BASE/api/debts/$DEBT_ID/pay" | jq
```

The debt is paid. Reusing the same repayment key/body does not pay it twice.
A new payment exceeding the remaining balance is rejected.

## 6. Create, confirm and deliver a flat order

```bash
ORDER_KEY=$(new_key)
jq -n --arg product "$PRODUCT_ID" '{
  customer_name:"Documentation customer",customer_phone:"+21612345678",
  delivery_fee:"1.500",items:[{product_id:$product,quantity:1}]
}' > "$WORK/order.json"

curl --silent --show-error --fail-with-body \
  --header "@$WORK/headers" -H "Idempotency-Key: $ORDER_KEY" \
  --data-binary "@$WORK/order.json" "$BASE/api/orders/flat" > "$WORK/order-response.json"
ORDER_ID=$(jq -er '.id' "$WORK/order-response.json")

CONFIRM_KEY=$(new_key)
curl --silent --show-error --fail-with-body -X PATCH \
  --header "@$WORK/headers" -H "Idempotency-Key: $CONFIRM_KEY" \
  --data '{"status":"confirmed"}' "$BASE/api/orders/$ORDER_ID/status" | jq

DELIVER_KEY=$(new_key)
curl --silent --show-error --fail-with-body -X PATCH \
  --header "@$WORK/headers" -H "Idempotency-Key: $DELIVER_KEY" \
  --data '{"status":"delivered"}' "$BASE/api/orders/$ORDER_ID/status" | jq
```

Before delivery, the order does not reserve/decrease stock. Delivery records a
6.500 TND cash sale, including the fee, and deducts one unit. Do not generate a
fresh delivery key because the first response was lost; retry its original request.

## 7. Read reports and end the session

```bash
curl --silent --show-error --fail-with-body --header "@$WORK/headers" \
  "$BASE/api/reports/daily" | jq

curl --silent --show-error --fail-with-body \
  --header "@$WORK/headers" --data '{}' "$BASE/api/auth/logout" | jq
```

Reports default to today in Tunis business time. Optional date filters are
`?from=2026-10-01&to=2026-10-31`. All successful application operations currently
return HTTP 200; inspect `success` and actual response fields, not a presumed 201.
Errors have status-specific meanings listed in troubleshooting. Logout revokes
the API session; the temporary header/body files are removed by the shell trap.
