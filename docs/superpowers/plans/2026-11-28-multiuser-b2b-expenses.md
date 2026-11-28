# Multi-user, B2B, stock, expenses, report: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native, in this session; owner said "start building").

**Goal:** Turn BillBook into a live multi-user app with admin/employee roles, B2B GST invoices, stock with per-item margin, expenses, staff salary and an admin monthly profit report, with a demo mode so it can be tried before Firebase is set up.

**Architecture:** Keep the in-memory `db` and `save()` that the views already use. Add `store.js`, which sits behind `save()`. It diffs `db` against a shadow copy and pushes changes to a backend: `local` (localStorage, demo and offline) or `firebase` (Auth + Firestore, loaded when `firebase-config.js` is filled in). Restricted collections are never loaded for employees: in Firebase the rules refuse the read, and in demo mode the local backend filters them out. Pure money math lives in `calc.js`, which has no DOM and is tested in Node.

**Tech Stack:** Plain HTML/CSS/JS (no build), Firebase v10 modular SDK from the gstatic CDN, Node (`node --test`) for `calc.js` tests.

**Spec:** `docs/superpowers/specs/2026-11-28-multiuser-b2b-expenses-design.md`

## Global Constraints
- Free Firebase Spark plan only: Auth + Firestore; no Cloud Functions, no Storage.
- No build step, no dependencies. Bill items never carry a cost.
- Employees never receive `purchases`, `expenses`, `staff`, `productCosts` or report data.
- Existing local data (`billbook-v1`) must be preserved and importable.
- Photos behind one module (`putImage/getImage/deleteImages`) so Storage can replace it later.

## Review Focus
- Employee on an admin's previously used phone: sign-out clears in-memory data and the offline cache.
- Sale of a product with qty 0 or below: warn, but allow (shop reality).
- Back-dated purchase changes the cost of earlier sales: margin recomputes, no stored values go stale.
- Month with zero sales: report shows ₹0 and no divide-by-zero or NaN%.
- Deactivated employee with a live session: next write fails with a clear message.

---

### Task 1: `calc.js` pure money math (Node-tested)
**Files:** Create `calc.js`, `tests/calc.test.js`
**Interfaces — Produces** (also exported via `module.exports` when `module` exists, else `window.Calc`):
- `unitCostAt(productId, date, purchases) -> number|null` — moving average of purchase-line cost for lines dated `<= date`; null if none.
- `billCogs(bill, purchases) -> {cost:number, unknownRevenue:number}` — cost of linked items at `bill.date`; revenue of unlinked or no-cost items goes to `unknownRevenue`.
- `monthReport(ym, db) -> {sales, collected, cogs, gross, expensesByCat, salaries, expenses, net, marginPct, unknownRevenue, billCount}`; `marginPct` is 0 when sales is 0.
- `itemMargins(ym, db) -> [{productId,name,qty,revenue,cost,profit,marginPct}]` sorted by profit desc.
- `staffMonth(staff, ym, expenses) -> {due, paid, advances, bonus, balance}`.
- [ ] Failing tests: moving average across two purchases (10@100, 10@120 → 110), cost as of an earlier date ignores later purchase, zero-sales month has `marginPct === 0`, discount is spread pro-rata over items, staff balance = salary − paid salary − advances.
- [ ] Run `node --test tests/` → FAIL; implement; → PASS. Commit.

### Task 2: Store layer, roles, sign-in gate (demo backend)
**Files:** Create `store.js`; modify `app.js` (load/save, route gate, nav), `index.html`, `styles.css`
**Interfaces — Produces:** `Store.init() -> Promise<Session|null>`; `Store.signIn(email,pw)`; `Store.signOut()`; `Store.setupShop({shopName,name,email,password})`; `Store.addEmployee({name,email,password})`; `Store.setActive(uid,bool)`; `Store.sync(db)` (diff + write); `Store.nextBillNo() -> Promise<number>`; `Store.cloud: boolean`; `Store.session: {uid,name,role}`. Collections handled: customers, bills, products, productCosts(derived, not stored in demo), purchases, expenses, staff; meta: settings, categories, expenseCategories.
- [ ] Replace `load()`/`save()` in `app.js` with `Store`-backed versions; `db` gains `products, purchases, expenses, staff, expenseCategories`.
- [ ] Sign-in screen (email, password; "Try demo as Admin / as Employee" when not cloud). `isAdmin()` helper; nav shows **Money** (admin) in place of nothing for employees; routes `money/*` redirect employees to home.
- [ ] Verify in browser: employee demo session has empty restricted arrays and cannot reach `#/money`.

### Task 3: B2B customers and GST invoices
**Files:** modify `app.js` (customer form, bill form, bill view, share/print), `styles.css`
- [ ] Customer: `type` (`retail|business`), `gstin`, `address`, `creditDays`; filter chip on Customers; due date and "overdue" on pending rows for credit customers.
- [ ] Bill: `gst: {rate, mode:'cgst-sgst'|'igst'|'none'}`, `docType: 'bill'|'invoice'`; `billTotal` includes tax; invoice layout shows seller GSTIN, buyer GSTIN, taxable value, tax split. `createdBy/createdByName` recorded.
- [ ] Verify bill math with an example: ₹10,000 + 18% = ₹11,800; discount applies before tax.

### Task 4: Products and stock in billing
**Files:** modify `app.js` (item row, bill save/delete), create `money.js` section for Stock
- [ ] Item row suggests products (name, price, qty on hand); picking one sets `productId`, price, category. Free text still works.
- [ ] Saving, editing and deleting a bill adjusts `product.qty`; out-of-stock shows a warning toast but does not block.
- [ ] Stock screen: list, add/edit product, adjust stock with reason; cost and margin columns admin-only.

### Task 5: Money area: Expenses, Purchases, Staff
**Files:** create `money.js`; modify `index.html`, `app.js` router
- [ ] `#/money` hub (admin): tiles for Report, Expenses, Purchases, Stock, Staff.
- [ ] Expenses: quick-add (amount, category, date, note, paid-to, mode, receipt photo), month filter, category totals, add category.
- [ ] Purchases: supplier, lines (product or free text, qty, unit cost), paid/pending, saving increments stock; supplier dues list.
- [ ] Staff: add/edit, "Pay salary / advance / bonus" creates an expense (category Salaries, `staffId`, `kind`); month dues via `Calc.staffMonth`.

### Task 6: Monthly report
**Files:** modify `money.js`; modify `styles.css`
- [ ] Month picker; verdict banner ("In profit ₹X" green / "Loss ₹X" red); sales, collected, COGS, gross, expenses by category (salaries separate), net, margin %; 6-month trend bars; previous-month comparison; dues (customers, suppliers) and stock value; Items tab from `Calc.itemMargins`; note about items without cost data.

### Task 7: Sample data v2
**Files:** modify `sample.js`
- [ ] Generate for the last 6 months: ~15 products with opening stock, purchases from 4 suppliers, 100 customers (about 25 business with GSTIN), bills linked to products with GST on business invoices, monthly expenses (rent, electricity, internet, trips, repairs), 3 staff with salary payments, and one admin plus two employee demo logins. Include a month with a loss so the red verdict is visible. Replace the "Try with demo data" flow.

### Task 8: Firebase backend, rules, setup guide
**Files:** create `firebase-config.js`, `store-firebase.js`, `firestore.rules`; modify `README.md`, `sw.js`
- [ ] `store-firebase.js`: implements the same `Store` API with Auth, `onSnapshot` per allowed collection (employees skip restricted ones), transactional bill numbers (`meta/counters`), employee creation via secondary app, photos in `photos/{id}` with `scope`.
- [ ] `firestore.rules` per the spec's role table, including employee `products` update limited to `affectedKeys().hasOnly(['qty'])`.
- [ ] README: 5-minute Firebase setup and a manual test matrix (collection × role).
- [ ] Offline cache clear on sign-out; service worker caches the new files.

### Task 9: Verify and commit
- [ ] `node --test tests/`; browser walkthrough in demo mode as admin and as employee (screenshots); commit in logical pieces.
