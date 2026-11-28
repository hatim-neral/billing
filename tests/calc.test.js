const test = require('node:test');
const assert = require('node:assert');
const C = require('../calc.js');

const purchases = [
  { date: '2026-01-05', lines: [{ productId: 'p1', qty: 10, unitCost: 100 }] },
  { date: '2026-02-10', lines: [{ productId: 'p1', qty: 10, unitCost: 120 }] },
];

test('unitCostAt is a moving average of purchases up to the date', () => {
  assert.strictEqual(C.unitCostAt('p1', '2026-03-01', purchases), 110);
});
test('unitCostAt ignores later purchases', () => {
  assert.strictEqual(C.unitCostAt('p1', '2026-01-20', purchases), 100);
});
test('unitCostAt is null with no purchase yet', () => {
  assert.strictEqual(C.unitCostAt('p1', '2026-01-01', purchases), null);
  assert.strictEqual(C.unitCostAt('zzz', '2026-03-01', purchases), null);
});

test('billCogs: cost of linked items, unlinked revenue reported, discount pro-rata', () => {
  const bill = { date: '2026-03-01', discount: 100, items: [
    { productId: 'p1', qty: 2, price: 300 },   // cost 2*110 = 220, revenue 600
    { name: 'free text', qty: 1, price: 400 }, // unlinked, revenue 400
  ] };
  const r = C.billCogs(bill, purchases);
  assert.strictEqual(r.cost, 220);
  // 400 less its 40% share of the ₹100 discount (400/1000*100 = 40)
  assert.strictEqual(r.unknownRevenue, 360);
});

const db = {
  purchases,
  bills: [
    { id: 'b1', date: '2026-03-02', discount: 0, items: [{ productId: 'p1', qty: 2, price: 300, name: 'Watch' }],
      gst: { rate: 18, mode: 'cgst-sgst' }, payments: [{ amount: 500, date: '2026-03-02' }] },
  ],
  expenses: [
    { date: '2026-03-03', category: 'Rent', amount: 100 },
    { date: '2026-03-04', category: 'Salaries', amount: 50, staffId: 's1', kind: 'salary' },
  ],
  products: [{ id: 'p1', name: 'Watch' }],
};

test('monthReport: sales exclude GST, net = gross - expenses', () => {
  const r = C.monthReport('2026-03', db);
  assert.strictEqual(r.sales, 600);
  assert.strictEqual(r.collected, 500);
  assert.strictEqual(r.cogs, 220);
  assert.strictEqual(r.gross, 380);
  assert.strictEqual(r.expenses, 150);
  assert.strictEqual(r.salaries, 50);
  assert.strictEqual(r.net, 230);
  assert.strictEqual(r.billCount, 1);
});

test('monthReport: empty month has zero margin, no NaN', () => {
  const r = C.monthReport('2025-01', db);
  assert.strictEqual(r.sales, 0);
  assert.strictEqual(r.marginPct, 0);
  assert.strictEqual(r.net, 0);
});

test('monthReport: untracked sales excluded from profit by default, included with option', () => {
  const d2 = { ...db, bills: [{ id: 'b2', date: '2026-03-02', discount: 0, items: [{ name: 'x', qty: 1, price: 1000 }], payments: [] }] };
  assert.strictEqual(C.monthReport('2026-03', d2).gross, 0);
  assert.strictEqual(C.monthReport('2026-03', d2).unknownRevenue, 1000);
  assert.strictEqual(C.monthReport('2026-03', d2, { untracked: 'full' }).gross, 1000);
});

test('itemMargins ranks by profit', () => {
  const m = C.itemMargins('2026-03', db);
  assert.strictEqual(m.length, 1);
  assert.strictEqual(m[0].profit, 380);
  assert.strictEqual(m[0].marginPct, Math.round(380 / 600 * 1000) / 10);
});

test('staffMonth: balance = salary - paid salary - advances', () => {
  const staff = { id: 's1', monthlySalary: 1000 };
  const ex = [
    { staffId: 's1', date: '2026-03-05', kind: 'salary', amount: 600 },
    { staffId: 's1', date: '2026-03-10', kind: 'advance', amount: 100 },
    { staffId: 's1', date: '2026-03-12', kind: 'bonus', amount: 50 },
    { staffId: 's1', date: '2026-04-01', kind: 'salary', amount: 999 },
  ];
  const r = C.staffMonth(staff, '2026-03', ex);
  assert.deepStrictEqual(r, { due: 1000, paid: 600, advances: 100, bonus: 50, balance: 300 });
});

test('loanStatus: balance, EMIs left and next due date', () => {
  const loan = { id: 'l1', amount: 50000, totalPayable: 60000, emi: 5000, emiDay: 10, date: '2026-01-10' };
  const ex = [{ loanId: 'l1', date: '2026-02-10', amount: 5000 }, { loanId: 'l1', date: '2026-03-10', amount: 5000 }, { category: 'Rent', date: '2026-03-01', amount: 99999 }];
  const s = C.loanStatus(loan, ex, '2026-03-20');
  assert.strictEqual(s.paid, 10000);
  assert.strictEqual(s.left, 50000);
  assert.strictEqual(s.monthsLeft, 10);
  assert.strictEqual(s.nextDue, '2026-04-10');
  assert.strictEqual(s.overdue, false);
});
test('loanStatus: unpaid EMI past its day is overdue; payable defaults to amount; cleared loan has no due date', () => {
  const loan = { id: 'l2', amount: 20000, emi: 5000, emiDay: 5, date: '2026-01-05' };
  const s = C.loanStatus(loan, [], '2026-03-20');
  assert.strictEqual(s.nextDue, '2026-03-05');
  assert.strictEqual(s.overdue, true);
  assert.strictEqual(s.left, 20000);
  const done = C.loanStatus(loan, [{ loanId: 'l2', date: '2026-02-01', amount: 20000 }], '2026-03-20');
  assert.strictEqual(done.left, 0);
  assert.strictEqual(done.nextDue, null);
});
test('loan repayments reduce profit through expenses', () => {
  const d = { bills: [], purchases: [], products: [], expenses: [{ date: '2026-03-05', category: 'Loan repayment', amount: 5000, loanId: 'l1' }] };
  const r = C.monthReport('2026-03', d);
  assert.strictEqual(r.expensesByCat['Loan repayment'], 5000);
  assert.strictEqual(r.net, -5000);
});
