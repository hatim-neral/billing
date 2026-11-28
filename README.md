<p align="center">
  <img src="icons/icon-192.png" width="88" alt="BillBook logo">
</p>

<h1 align="center">BillBook</h1>

<p align="center">
  <b>Billing for your shop, right on your phone.</b><br>
  Make bills in seconds, know exactly who owes you, and see your revenue at a glance.
</p>

<p align="center">
  <a href="https://hatim-neral.github.io/billing/"><b>▶ Open the live demo</b></a>
</p>

<p align="center">
  <img src="docs/screenshots/home.png" width="240" alt="Home: today's sales and revenue">
  <img src="docs/screenshots/new-bill.png" width="240" alt="Making a bill">
  <img src="docs/screenshots/customer.png" width="240" alt="Customer history">
</p>

---

## Why BillBook

Made for shops that sell watches, sunglasses, frames, clothing and similar goods, to walk-in customers and to businesses.

**Sales**
- **Bills in seconds.** Type *"Cartier watch"*, tap Next, type *10000*. Items you've sold before are suggested with their last price.
- **B2B ready.** Mark a customer as a business (GSTIN, state, credit days) and the bill becomes a GST tax invoice with CGST+SGST or IGST. Overdue credit is flagged.
- **Get paid faster.** Scan-to-pay UPI QR, part-payments, WhatsApp reminders, product photos on bills.

**Two kinds of login**
- **Owner (admin)** sees everything.
- **Employees** log in on their own phones. They can bill, take payments and see customers and stock quantities. They **cannot see purchases, costs, expenses, salaries or profit**. This is enforced by the database rules (`firestore.rules`), so that data is never sent to their phone.

**Know if you are in profit** (owner only)
- **Stock and margin.** Buy stock under Money → Purchases; stock goes down as you sell. Cost is tracked per item, so you see profit per item.
- **Expenses.** Rent, electricity, business trips, repairs, marketing, anything. Add your own categories and receipt photos.
- **Staff and salary.** Monthly salary per person, pay salary / advance / bonus, see what is still due. It all lands in expenses.
- **Loans.** Record each loan, pay EMIs with one tap, and see what is left, EMIs remaining, what is due this month and your fixed monthly costs. Repayments count as expenses, so they reduce profit in the report.
- **Monthly report.** Sales − cost of goods sold − expenses (including salaries) = profit or loss, with last month's comparison, a 6-month trend, where the money went, best items, and what customers and suppliers owe.

## Try it

1. Open **https://hatim-neral.github.io/billing/** on your phone in Chrome.
2. Tap **Try with demo data** to explore it with 100 sample customers. You can remove them later under **More**.
3. Under **More**, add your UPI ID to show a scan-to-pay QR on pending bills.
4. To install it like an app, tap **Install** on the home screen, or open Chrome's menu and choose **Add to Home screen**.

<p align="center">
  <img src="docs/screenshots/welcome.png" width="200" alt="Welcome screen">
  <img src="docs/screenshots/dashboard.png" width="200" alt="Monthly sales chart">
  <img src="docs/screenshots/bill.png" width="200" alt="A bill with a product photo">
  <img src="docs/screenshots/upi.png" width="200" alt="Scan-to-pay UPI QR on a pending bill">
  <img src="docs/screenshots/pending.png" width="200" alt="Pending bills">
</p>

## Two ways to run it

**Local mode (default).** No setup. Data stays on one phone. Use it to try everything: on the first screen tap **Try with demo data** to get a year of sample sales, purchases, expenses and staff, with demo logins for the owner and for employees (password `demo123`). In local mode the employee view hides the owner's data, but it is **not secure**, because the data is on the phone. Use live mode for real employees.

**Live mode (free, recommended for a real shop).** Everyone logs in on their own phone and the data syncs through Google Firebase on its free plan.

### Go live (about 5 minutes)

1. Open <https://console.firebase.google.com>, click **Add project**, name it, and turn off Google Analytics.
2. **Build → Authentication → Get started → Email/Password → Enable.**
3. **Build → Firestore Database → Create database** (production mode, any region near you).
4. In Firestore → **Rules**, replace everything with the contents of [`firestore.rules`](firestore.rules) and click **Publish**.
5. **Project settings (gear) → Your apps → Web `</>`** → register an app → copy the `firebaseConfig` values.
6. Paste them into [`firebase-config.js`](firebase-config.js) (the example is in the file) and publish the site.
7. Open the site, tap **First time? Set up your shop**, and create the owner account. **Do this straight away**: until the shop exists, the first person to set one up becomes the owner.
8. Add employees under **More → Team logins**. Each gets their own email and password.
9. Optional: on the demo phone, **More → Download backup** first. Your existing local bills are uploaded when you create the shop.

Stays free: this uses only Authentication and Firestore (Spark plan). Photos are stored as small compressed images inside Firestore. If you ever need Firebase Storage, only the photo functions in `app.js` and `store-firebase.js` change.

### Check the security yourself

Sign in as an employee and confirm each line:

| Try this as an employee | Expected |
|---|---|
| Open `#/money` | Sent back to home |
| Money tab | Not shown |
| Firebase console → Rules playground, read `expenses/x`, `purchases/x`, `staff/x` as the employee | Denied |
| Create a bill | Works; stock goes down |
| Edit someone else's bill | No Edit button; the rules also refuse it |
| Add a payment to someone else's bill | Works |
| Delete a bill | No button; the rules refuse it |

## Your data

In local mode everything is on the device (bills in localStorage, photos in IndexedDB). In live mode it is in your Firebase project. Use **More → Download backup** regularly in either mode.

## For developers

There is no build step and no dependencies. It is plain HTML, CSS and JavaScript.

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

| File | Purpose |
| --- | --- |
| `index.html` | App shell, navigation, link-preview tags |
| `app.js` | All screens, storage and logic |
| `sample.js` | Optional demo data generator |
| `styles.css` | Styles for light and dark mode |
| `manifest.json`, `sw.js`, `icons/` | Installable app and offline support |
