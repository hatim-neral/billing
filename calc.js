'use strict';
// Pure money math: no DOM, no storage. Used by the report and tested with `node --test tests/`.
(function () {
  const r2 = n => Math.round(n * 100) / 100;
  const sum = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0);

  // Moving-average cost of a product from all purchase lines dated on or before `date`.
  function unitCostAt(productId, date, purchases) {
    let qty = 0, total = 0;
    for (const p of purchases || []) {
      if (p.date > date) continue;
      for (const l of p.lines || []) {
        if (l.productId === productId && l.qty > 0) { qty += l.qty; total += l.qty * l.unitCost; }
      }
    }
    return qty ? total / qty : null;
  }

  const subtotal = b => sum(b.items, i => i.qty * i.price);
  const taxable = b => Math.max(0, subtotal(b) - (b.discount || 0));

  // Per-item revenue after the bill's discount is spread pro-rata.
  function itemRevenue(b, item) {
    const sub = subtotal(b);
    const share = sub ? 1 - Math.min(b.discount || 0, sub) / sub : 1;
    return item.qty * item.price * share;
  }

  function billCogs(bill, purchases) {
    let cost = 0, unknownRevenue = 0;
    for (const it of bill.items) {
      const uc = it.productId ? unitCostAt(it.productId, bill.date, purchases) : null;
      if (uc == null) unknownRevenue += itemRevenue(bill, it);
      else cost += it.qty * uc;
    }
    return { cost: r2(cost), unknownRevenue: r2(unknownRevenue) };
  }

  function monthReport(ym, db, opts = {}) {
    const bills = (db.bills || []).filter(b => b.date.startsWith(ym));
    const sales = r2(sum(bills, taxable));
    const collected = r2(sum(db.bills || [], b => sum((b.payments || []).filter(p => p.date.startsWith(ym)), p => p.amount)));
    let cogs = 0, unknownRevenue = 0;
    for (const b of bills) {
      const c = billCogs(b, db.purchases);
      cogs += c.cost; unknownRevenue += c.unknownRevenue;
    }
    cogs = r2(cogs); unknownRevenue = r2(unknownRevenue);
    const counted = opts.untracked === 'full' ? sales : r2(sales - unknownRevenue);
    const gross = r2(counted - cogs);
    const expensesByCat = {};
    let expenses = 0, salaries = 0;
    for (const e of db.expenses || []) {
      if (!e.date.startsWith(ym)) continue;
      expensesByCat[e.category] = r2((expensesByCat[e.category] || 0) + e.amount);
      expenses += e.amount;
      if (e.category === 'Salaries') salaries += e.amount;
    }
    expenses = r2(expenses); salaries = r2(salaries);
    const net = r2(gross - expenses);
    return { sales, collected, cogs, gross, expensesByCat, salaries, expenses, net, unknownRevenue,
      marginPct: counted > 0 ? Math.round(net / counted * 1000) / 10 : 0, billCount: bills.length };
  }

  function itemMargins(ym, db) {
    const by = {};
    for (const b of (db.bills || []).filter(b => b.date.startsWith(ym))) {
      for (const it of b.items) {
        if (!it.productId) continue;
        const uc = unitCostAt(it.productId, b.date, db.purchases);
        if (uc == null) continue;
        const row = by[it.productId] || (by[it.productId] = {
          productId: it.productId, name: (db.products || []).find(p => p.id === it.productId)?.name || it.name,
          qty: 0, revenue: 0, cost: 0 });
        row.qty += it.qty; row.revenue += itemRevenue(b, it); row.cost += it.qty * uc;
      }
    }
    return Object.values(by).map(r => {
      const revenue = r2(r.revenue), cost = r2(r.cost), profit = r2(revenue - cost);
      return { ...r, revenue, cost, profit, marginPct: revenue ? Math.round(profit / revenue * 1000) / 10 : 0 };
    }).sort((a, b) => b.profit - a.profit);
  }

  function staffMonth(staff, ym, expenses) {
    const mine = (expenses || []).filter(e => e.staffId === staff.id && e.date.startsWith(ym));
    const by = k => r2(sum(mine.filter(e => e.kind === k), e => e.amount));
    const due = staff.monthlySalary || 0, paid = by('salary'), advances = by('advance'), bonus = by('bonus');
    return { due, paid, advances, bonus, balance: r2(due - paid - advances) };
  }

  const shiftYm = (ym, n) => { const d = new Date(ym + '-01T00:00'); d.setMonth(d.getMonth() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

  // A loan's balance is what you must repay minus the repayments recorded as expenses (loanId).
  function loanStatus(loan, expenses, todayIso) {
    const mine = (expenses || []).filter(e => e.loanId === loan.id);
    const paid = r2(sum(mine, e => e.amount));
    const payable = loan.totalPayable || loan.amount;
    const left = Math.max(0, r2(payable - paid));
    const emi = loan.emi || 0;
    const ym = todayIso.slice(0, 7);
    const paidThisMonth = r2(sum(mine.filter(e => e.date.startsWith(ym)), e => e.amount));
    let nextDue = null, overdue = false;
    if (left > 0 && emi > 0) {
      const day = String(Math.min(loan.emiDay || 1, 28)).padStart(2, '0');
      const doneThisMonth = paidThisMonth >= emi - 0.5 || loan.date.slice(0, 7) === ym;
      nextDue = `${doneThisMonth ? shiftYm(ym, 1) : ym}-${day}`;
      overdue = nextDue < todayIso;
    }
    return { paid, payable, left, emi, paidThisMonth, nextDue, overdue, monthsLeft: emi > 0 && left > 0 ? Math.ceil(left / emi) : null };
  }

  const api = { loanStatus, unitCostAt, billCogs, monthReport, itemMargins, staffMonth, taxable, itemRevenue };
  if (typeof module !== 'undefined') module.exports = api; else window.Calc = api;
})();
