# Store workflows and operating rules

[Documentation hub](README.md) · [API recipes](API_RECIPES.md) · [Troubleshooting](TROUBLESHOOTING.md)

## Before opening the register

1. Confirm the selected store name/code; each store has its own catalog and stock.
2. Verify the service is reachable and the date/report period is correct.
3. Resolve any recovered/uncertain checkout before starting a second sale.
4. Verify your scanner acts as a keyboard, sends Enter, and scans the intended barcode.
5. Use individual employee accounts rather than sharing an owner password.

## Products

**Products → Add product** captures a name, barcode, category, selling price, cost,
opening quantity and low-stock threshold. A barcode is optional; if supplied it
must be unique among active products in that store. It does not download a name,
photo or price from an external catalog.

Editing a product changes future catalog details, not completed receipt snapshots.
Archiving preserves history and is allowed only when no batch stock remains. Sell
or correctly account for the remaining units first; do not falsify stock just to
make archive succeed.

A low-stock alert includes quantities **at or below** the configured threshold.
The UI's price is TND with three decimal places; the API returns millimes.

## Receive and damage stock

**Inventory → Receive stock** creates a batch with its own quantity, unit cost and
optional supplier. Two deliveries at different costs remain separate batches.
FIFO sales consume the oldest received available units.

**Record damage** selects a batch, quantity and reason. It removes those units
and records a cost loss. It cannot remove more than the available batch quantity.
Use a specific reason so the stock ledger remains understandable.

The current receipt/damage pickers initially fetch up to 100 products/batches.
For larger catalogs, use the native API or extend the pickers with server-side
search/pagination; do not assume every record is present in a dropdown.

## Barcode-first sale

1. Open **Sell** and scan in the scan field, or choose a product card.
2. Adjust quantity before submission; the bag prevents adding more than its known
   available stock, and Rust rechecks actual stock transactionally.
3. Choose cash, card or debt. Debt requires a customer name.
4. Complete the sale. During dispatch the bag is locked; do not open another tab
   to "try again" if the result is delayed.
5. Confirm the receipt. The displayed success total is the server result.

Card is a recorded tender type only. Collect/confirm external payment using your
actual provider before recording it; this app does not authorize a card transaction.

The cart freezes its displayed selling prices for checkout. Product edits in another
session do not silently rewrite the submitted request. Concurrent stock changes
may still cause a definite insufficient-stock rejection, in which case refresh
and correct the cart before a new attempt.

## Connection lost during checkout

"Request failed" does not necessarily mean "sale did not happen". The server may
have committed before the response was lost.

- Keep the bag unchanged; use **Retry same sale**.
- The same key and frozen payload are reused. A committed result is returned,
  rather than deducting stock a second time.
- The frontend keeps a per-user/store recovery snapshot in the same tab's
  sessionStorage. After a reload, open Sell and resolve the recovered attempt.
- Switching stores or signing out is blocked while the unresolved attempt is active.
- If the session expires, sign in again as the same user/store to recover it.
- If the tab was closed, storage cleared, database restored or identity changed,
  inspect Sales and reconcile first. Recovery is not guaranteed across those events.

Do not manually generate a fresh key for an uncertain transaction. Do not edit
browser storage to unlock the bag without reconciling the accounting records.

## Receipts, corrections and voids

**Sales** lists completed and voided records. Employees see their own sale history;
managers can inspect store sales. Receipt details can be printed through the browser.
These are operational receipts, not a claim of fiscal certification.

Completed sales are immutable. A manager corrects an eligible mistake by **voiding**
the original sale and recording a new corrected sale. Voiding returns stock to the
original batches and preserves the voided record.

Voiding is rejected when the sale has debt repayments or is linked to a delivered
order. No partial-return/refund workflow is implemented. Financial reconciliation
for those cases requires a separately designed, audited procedure.

## Debts and repayments

A debt sale creates a balance atomically with the sale. **Debts → Add debt** creates
a standalone balance for pre-existing obligations; do not also add a manual debt
for a sale that already generated one.

**Record payment** accepts a positive amount no greater than the remaining balance.
Repaying the final amount marks the debt paid. Overpayment and payment to closed
debt are rejected. Due dates use valid `YYYY-MM-DD` dates; the stored status is not
an automatic overdue scheduler.

A repayment reduces the receivable balance. It is not another product sale and
should not be mistaken for new product revenue.

## Staff flat orders

Add catalog products to the Sell bag, then choose **Create flat order**. Enter the
customer, Tunisian phone, optional address/notes and delivery fee. This saves a
manual order; **stock is not reserved or deducted yet**.

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> confirmed
    pending --> cancelled
    confirmed --> delivered
    confirmed --> cancelled
```

On a pending order, staff can set unit prices before confirming. Delivery requires
enough stock for every item and creates one cash sale including the delivery fee.
Repeating the delivery action cannot create a second delivery sale. Delivered and
cancelled orders cannot be moved back to pending through the supported API.

Customer ordering remains a backend capability but is not a frontend shopping
feature. The frontend lists only flat orders. Do not enable customer orders in the
API and expect a customer portal to appear.

## Customers, team and stores

- **Customers** creates contact records, not customer login credentials.
- **Team** creates employees with a phone/password and optional salary metadata.
  Password sharing/reset must use a secure channel. Disabling an employee revokes
  sessions and preserves their historical sales/audit references.
- Each employee has one home store. Separate store assignment is not a multi-store
  membership editor; a manager can own multiple stores and switch active store.
- **Stores → Switch store** changes the current session's active store and clears
  the working bag. Do not switch during an unresolved checkout.
- Public owner registration is controlled by deployment configuration, not the
  ordinary employee screen.

## Reports

The default period is today in Africa/Tunis (UTC+1). Manager reports show revenue,
FIFO cost/gross profit, inventory, outstanding debt and losses. The trend is a
last-seven-days view even when the report's selected summary period is different.
Best sellers use the selected summary period.

Voided sales are excluded from completed-sales revenue. Gross profit is not net
profit after expenses, taxes, payroll or rent. Salary values do not automatically
create expense records. Exported CSV is a report, not a backup of the database.
