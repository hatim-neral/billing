# BillBook: multi-user, B2B, purchases, expenses, profit report

Date: 2026-11-28 · Status: awaiting approval

## Intent
BillBook is a single-phone, offline retail billing app. The owner now wants to run the whole business from it: sell to businesses (B2B) as well as walk-in customers, let employees bill from their own phones **without ever being able to see purchases, expenses or profit**, record all expenses, and see a monthly "are we in profit?" report.

## Goals
1. Login with roles: **admin** (everything) and **employee** (sales only).
2. Real security: restricted data is never sent to an employee's phone. Enforced by server-side rules, not by hiding screens.
3. Live sync across all phones; still usable offline (queued writes).
4. B2B: customer type (retail/business), GSTIN, credit terms; GST tax invoices.
5. Purchases (stock bought) and Expenses (rent, electricity, trips, other), admin-only.
6. **Stock tracking with per-item margin:** products with quantity on hand and cost, stock going up on purchase and down on sale, profit per item.
7. **Staff and salary:** staff list with monthly salary, record salary/advance/bonus payments, salary due per month; all counted in expenses.
8. Admin monthly report: sales − cost of goods sold − expenses (incl. salaries) = profit/loss, plus trend chart and breakdowns.
9. Keep the current look, speed of billing, and no-build plain HTML/JS stack.

## Non-goals
- Batch/serial/expiry tracking, barcode scanning, stock transfers between locations, purchase returns (first version).
- More than two roles; per-employee permission toggles.
- Native apps, multi-shop/multi-tenant.
- Full payroll: PF/ESI/TDS, payslips, attendance-based pay (first version records amounts and payments only).

## Anti-goals (failure even if it "works")
- Any path where an employee's client can read purchases, expenses or profit data (including the backup/export file, the report route, or cached data from an earlier admin login on the same phone).
- Slower bill creation than today.
- Losing the owner's existing data during migration.

## Constraints
- Free Firebase **Spark** plan: Auth (email/password) + Firestore only. No Cloud Functions, and no Firebase Storage (both need the paid plan).
- Firestore doc limit 1 MiB; free quota 50k reads / 20k writes per day, 1 GB.
- App is hosted as static files (GitHub Pages); Firebase web config is public by design, so **security rests entirely on Firestore rules**.
- The owner must create the Firebase project and paste the config; the setup steps go in the README.

## Approaches considered
- **A. Firebase Auth + Firestore with security rules (chosen).** Roles enforced by rules; fits the no-build stack; live sync and offline built in.
- B. Supabase (Postgres + RLS). Equally secure and better for SQL reports, but the free tier pauses after inactivity and it needs a larger rewrite. Rejected.
- C. PIN-based "employee mode" on local data. Not secure (data is on the device). Rejected by the owner.

## Design

### Roles and auth
- `users/{uid}` = `{ name, role: 'admin'|'employee', active: bool, createdAt }`. Rules read this doc to decide access.
- First account created through the app's "Set up shop" flow becomes admin (rules allow creating `users/{uid}` with role admin only while the `meta/shop` doc does not yet exist).
- Admin adds an employee in Settings → Team: enters name, email, password. The client creates the Auth account through a **secondary Firebase app instance** (so the admin stays signed in), then writes `users/{newUid}` with role employee. Admin can deactivate (`active:false`, rules deny all access) and reset a password by email.
- Sign-in screen replaces the welcome screen for signed-out users. Sign-out clears the in-memory data and the Firestore offline cache for that user.

### Data model (Firestore)
| Collection | Fields (new in bold) | Employee | Admin |
|---|---|---|---|
| `customers/{id}` | existing + **type, gstin, creditDays, address** | read/create/update | all |
| `bills/{id}` | existing + **createdBy (uid), createdByName, gst (rate, amount, mode), docType** | read/create; update own bills; no delete | all |
| `products/{id}` | name, category, sellPrice, qty (on hand), lowStockAt, photo. **No cost.** | read; may update **only `qty`** (stock decrement on sale) | all |
| `productCosts/{id}` | productId, per-purchase cost lines | **none** | all |
| `purchases/{id}` | supplier, lines `[{productId?, name, qty, unitCost}]`, amount, gst, paid, date, note, photo | **none** | all |
| `staff/{id}` | name, role, monthlySalary, joinDate, active, optional linked `uid` | **none** | all |
| `expenses/{id}` | date, category, amount, note, paidTo, mode, photo, optional `staffId` + `kind` (salary/advance/bonus) | **none** | all |
| `meta/shop` | shopName, phone, address, upi, gstin, categories, expenseCategories | read | write |
| `meta/counters` | nextBillNo | transactional increment only | all |
| `users/{uid}` | see above | read own | all |

- Bill numbers come from a Firestore **transaction** on `meta/counters`, so two phones never issue the same number. Offline, a bill gets a temporary number resolved on reconnect (builder's call on exact scheme).
- Photos: compressed (~800px JPEG, targeting ≤60 KB) and stored as a base64 field on the owning doc (bill item, expense, purchase). Replaces IndexedDB for synced data. **Owner decision: stay on the free plan; Firebase Storage can be added later.** Photo access goes through one `savePhoto/loadPhoto` module so swapping to Storage later only touches that module.
- **Employees never receive** `purchases`, `expenses` or any aggregate derived from them; the report is computed client-side by admin from those collections.
- Bill items must not contain cost price. Cost lives only in admin-only `purchases`/`productCosts`.
- **Stock and margin:** a bill item may link to a product (`productId`); typing a name suggests matching products, but free-text items still work so billing speed is unchanged. Saving a bill decrements `products.qty` with Firestore `increment()` (safe when two phones sell at once); editing or deleting a bill restores it. A purchase with product lines increments `qty`. Cost per unit **as of the sale date** is derived by the admin client from purchase lines (moving average), so no cost is ever stored on a bill and employees can't learn it. Items not linked to a product show as "no cost data" and are excluded from margin (listed so the admin can fix them). Low-stock list and "stock value at cost" are admin-only; employees see quantity on hand only, with a "low/out of stock" warning when billing.
- **Salary:** each staff member has a monthly salary. Admin records a payment (salary, advance or bonus) with date and mode; it is saved as an `expenses` doc in the Salaries category linked by `staffId`, so it flows into the report automatically. A staff screen shows, per month, salary due, paid, advances and balance. Staff don't need a login (helpers, drivers); logged-in employees can be linked to a staff record.

### Security rules (outline; full rules file shipped as `firestore.rules`)
- Every rule requires `request.auth != null` and an active `users/{uid}` doc.
- `purchases`, `expenses`: `read, write` only if role == admin.
- `bills`: employees may `create` (with `createdBy == auth.uid`) and `update` only where `resource.data.createdBy == auth.uid`; `delete` admin only. Payments to older bills by another employee: builder to decide (see open items).
- `users`: a user cannot change their own role or `active`.
- Rules are tested with the Firebase emulator or a documented manual test matrix covering each collection × role.

### App changes
- Replace `load()/save()` with a thin sync layer: Firestore `onSnapshot` listeners fill the existing in-memory `db` (so most view code stays); writes go through `put(col, obj)` / `remove(col, id)` helpers, applied optimistically then sent to Firestore. Employee clients simply never subscribe to restricted collections.
- Role-aware router and nav: employees see Home (sales only, no profit), Bills, New, Customers, More (their profile and sign-out). Admin gets extra **Money** area: Purchases, Expenses, Report.
- **B2B:** customer form gets type, GSTIN, credit days; business bills offer GST invoice layout (GSTIN, taxable value, CGST/SGST or IGST by state code, invoice number) in the printed/shared/image bill; pending list shows due-date and overdue for credit-term customers.
- **Expenses screen:** quick-add (amount, category, date, note, optional receipt photo), list by month with category filter and totals. Default categories: Rent, Electricity, Salaries, Business trips, Transport, Repairs, Marketing, Internet/Phone, Tax, Other; admin can add more.
- **Stock screen (admin edit, employee read-only):** product list with qty, sell price, cost and margin (cost and margin admin-only), low-stock alerts, quick stock adjustment (damage/recount) with a reason. Opening stock entered when products are created.
- **Staff screen (admin):** staff list, add/edit salary, "Pay salary / advance / bonus" button, monthly dues.
- **Purchases screen:** quick-add (supplier, product lines with qty and unit cost, date, paid or pending, note, photo); supplier dues tracked; saving updates stock.
- **Monthly report (admin):** month picker; Sales (billed) and Collected, **Cost of goods sold**, **Gross profit**, Expenses by category (salaries shown separately), **Net profit/loss** with a clear green/red verdict, margin %, 6/12-month trend chart, top expense categories, and comparison with the previous month. Also shows outstanding customer dues, supplier dues, stock value at cost, and an **Items** tab ranking products by profit and margin %. Profit basis (documented on screen): sales − cost of the goods actually sold − expenses paid in the month. Purchases add to stock, not directly to profit, so buying a lot of stock doesn't look like a loss.
- **Migration:** on first admin login, if local `billbook-v1` data exists, offer "Upload existing data to cloud", then keep a local backup copy. Demo-data feature stays admin-only.
- **Backup/export:** admin only.
- Service worker: cache the Firebase SDK files for offline start. SDK loaded as ES modules from the gstatic CDN (no build step).

## Left to the builder
- Offline bill-number scheme; moving-average edge cases (negative stock, back-dated purchases);  exact GST rounding rules; chart styling; Firestore index needs; exact rules syntax; sign-in screen visuals.

## Open items (my proposals, tell me if wrong)
1. Employees can record payments on any bill (needed for collecting dues), but cannot edit bill items or delete bills made by others.
2. Employees see all sales and all customers' dues, not only their own.
3. Profit is sales − cost of goods sold − expenses (stock tracking now included). Cost uses moving average at the sale date. Existing bills have no product link, so they have no cost data; the admin may enter a one-time opening stock and costs, and old bills stay out of margin.
5. Salary is counted when paid (cash basis), with salary-due shown separately, not accrued into profit.
4. GST: simple single-rate-per-bill invoices (CGST+SGST or IGST). No e-invoicing/e-way bills.

## Setup the owner must do
Create a Firebase project, enable Email/Password auth, create a Firestore database, paste `firebase config` into `firebase-config.js`, and paste `firestore.rules` into the Rules tab. Step-by-step goes in the README.
