'use strict';

// Money area: report, expenses, purchases, stock, staff. Admin only, except the read-only stock list.
// Relies on globals from app.js (db, save, $, app, esc, money, toast, uid, sum, today, fmtDate, round2 ...)
// and Calc from calc.js.

const thisMonth = () => today().slice(0, 7);
const monthLabel = ym => new Date(ym + '-01T00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
function shiftMonth(ym, n) {
  const d = new Date(ym + '-01T00:00');
  d.setMonth(d.getMonth() + n);
  return localISO(d).slice(0, 7);
}
let reportUntracked = 'exclude';
const goTo = hash => { if (location.hash === hash) route(); else location.hash = hash; };

function moneyNav(current) {
  const items = [['', 'Report'], ['expenses', 'Expenses'], ['purchases', 'Purchases'], ['stock', 'Stock'], ['staff', 'Staff'], ['loans', 'Loans']];
  return `<div class="chips">${items.map(([k, l]) =>
    `<a class="chip ${k === current ? 'active' : ''}" href="#/money${k ? '/' + k : ''}">${l}</a>`).join('')}</div>`;
}

function monthPicker(ym, base) {
  const next = shiftMonth(ym, 1);
  return `<div class="month-pick">
    <a class="btn small" href="#/money${base}?m=${shiftMonth(ym, -1)}" aria-label="Previous month">‹</a>
    <b>${monthLabel(ym)}</b>
    ${next > thisMonth() ? '<span class="btn small" style="visibility:hidden">›</span>' : `<a class="btn small" href="#/money${base}?m=${next}" aria-label="Next month">›</a>`}
  </div>`;
}

function moneyRoute(parts, q) {
  const ym = /^\d{4}-\d{2}$/.test(q.get('m') || '') ? q.get('m') : thisMonth();
  const calcDb = () => ({ bills: db.bills, purchases: db.purchases, expenses: db.expenses, products: db.products });
  switch (parts[0]) {
    case undefined: return reportView(ym, calcDb());
    case 'expenses': return expensesView(ym, q.get('edit'));
    case 'purchases': return purchasesView();
    case 'stock': return stockView();
    case 'staff': return staffView(ym);
    case 'loans': return loansView();
    default: return notFound();
  }
}

// ---------- report ----------
function stockValue() {
  return round2(sum(db.products, p => p.qty > 0 ? p.qty * (Calc.unitCostAt(p.id, today(), db.purchases) || 0) : 0));
}

function profitTeaser() {
  const r = Calc.monthReport(thisMonth(), { bills: db.bills, purchases: db.purchases, expenses: db.expenses, products: db.products });
  const up = r.net >= 0;
  return `<a class="card verdict-mini ${up ? 'profit' : 'loss'}" href="#/money">
    <small>${monthLabel(thisMonth())} so far</small>
    <b>${up ? 'In profit' : 'In loss'} ${money(Math.abs(r.net))}</b>
    <small>Sales ${money(r.sales)} · Expenses ${money(r.expenses)} · Open full report ›</small></a>`;
}

function reportView(ym, cdb) {
  const r = Calc.monthReport(ym, cdb, { untracked: reportUntracked });
  const prev = Calc.monthReport(shiftMonth(ym, -1), cdb, { untracked: reportUntracked });
  const up = r.net >= 0;
  const diff = r.net - prev.net;
  const cats = Object.entries(r.expensesByCat).sort((a, b) => b[1] - a[1]);
  const maxCat = cats[0]?.[1] || 1;
  const trend = [];
  for (let i = 5; i >= 0; i--) {
    const k = shiftMonth(ym, -i);
    trend.push({ k, label: new Date(k + '-01T00:00').toLocaleDateString('en-IN', { month: 'short' }), net: Calc.monthReport(k, cdb, { untracked: reportUntracked }).net });
  }
  const maxAbs = Math.max(...trend.map(t => Math.abs(t.net)), 1);
  const items = Calc.itemMargins(ym, cdb);
  const customerDue = sum(db.bills.filter(isPending), billDue);
  const overdue = sum(db.bills.filter(isOverdue), billDue);
  const supplierDue = sum(db.purchases, p => Math.max(0, p.amount - (p.paid || 0)));

  app.innerHTML = `
    <h1>Money</h1>
    ${moneyNav('')}
    ${monthPicker(ym, '')}
    <section class="verdict ${up ? 'profit' : 'loss'}">
      <small>${monthLabel(ym)}</small>
      <div class="v-label">${up ? 'You are in profit' : 'You are making a loss'}</div>
      <div class="v-num">${up ? '+' : '−'}${money(Math.abs(r.net))}</div>
      <div class="v-sub">${r.sales ? `${r.marginPct}% net margin · ` : ''}${prev.sales || prev.expenses ? `${diff >= 0 ? 'Up' : 'Down'} ${money(Math.abs(diff))} vs ${new Date(shiftMonth(ym, -1) + '-01T00:00').toLocaleDateString('en-IN', { month: 'short' })}` : 'No earlier month to compare'}</div>
    </section>

    <div class="stats">
      <div class="stat"><small>Sales (excl. GST)</small><b>${money(r.sales)}</b></div>
      <div class="stat paid"><small>Collected</small><b>${money(r.collected)}</b></div>
      <div class="stat"><small>Cost of goods sold</small><b>${money(r.cogs)}</b></div>
      <div class="stat"><small>Gross profit</small><b>${money(r.gross)}</b></div>
      <div class="stat pending"><small>Expenses (incl. salaries)</small><b>${money(r.expenses)}</b></div>
      <div class="stat ${up ? 'paid' : 'loss'}"><small>Net profit</small><b>${up ? '' : '−'}${money(Math.abs(r.net))}</b></div>
    </div>
    <p class="muted fine-print">Net profit = sales − cost of the goods actually sold − expenses paid this month. Buying stock is not a loss until it is sold.</p>
    ${r.unknownRevenue > 0 ? `<div class="card note-card"><b>${money(r.unknownRevenue)}</b> of sales have no cost data (items not linked to a product). They are ${reportUntracked === 'full' ? '<b>counted as full profit</b>' : '<b>left out of profit</b>'}.
      <button class="btn small" data-act="toggle-untracked">${reportUntracked === 'full' ? 'Leave them out' : 'Count them as full profit'}</button></div>` : ''}

    <div class="card"><h2>Last 6 months, net profit</h2>
      <div class="net-chart">${trend.map(t => `<a class="ncol ${t.k === ym ? 'current' : ''}" href="#/money?m=${t.k}" aria-label="${monthLabel(t.k)}: ${t.net >= 0 ? 'profit' : 'loss'} ${money(Math.abs(t.net))}">
        <span class="nup">${t.net > 0 ? `<span class="nbar pos" style="height:${Math.max(t.net / maxAbs * 100, 3)}%"></span>` : ''}</span>
        <span class="ndown">${t.net < 0 ? `<span class="nbar neg" style="height:${Math.max(-t.net / maxAbs * 100, 3)}%"></span>` : ''}</span>
        <span class="nval ${t.net < 0 ? 'neg' : ''}">${t.net < 0 ? '−' : ''}${shortMoney(Math.abs(t.net))}</span>
        <span class="col-label">${t.label}</span></a>`).join('')}</div></div>

    <div class="card"><div class="card-head"><h2>Where the money went</h2><a href="#/money/expenses?m=${ym}">Expenses ›</a></div>
      ${cats.length ? cats.map(([c, v]) => `<div class="bar"><div class="bar-label"><span>${esc(c)}</span><b>${money(v)}</b></div>
        <div class="bar-track"><div class="bar-fill ${c === 'Salaries' ? 'alt' : ''}" style="width:${v / maxCat * 100}%"></div></div></div>`).join('')
        : '<p class="muted" style="margin:0">No expenses recorded this month.</p>'}
    </div>

    ${items.length ? `<div class="card"><h2>Best items by profit</h2>
      <div class="list flush">${items.slice(0, 6).map(i => `<div class="row"><div><strong>${esc(i.name)}</strong><small>${i.qty} sold · ${i.marginPct}% margin</small></div>
        <div class="amt ${i.profit < 0 ? 'neg' : ''}">${money(i.profit)}</div></div>`).join('')}</div>
      ${items.length > 6 ? `<p class="muted" style="margin:8px 0 0">Lowest: ${esc(items[items.length - 1].name)} (${items[items.length - 1].marginPct}%)</p>` : ''}</div>` : ''}

    <div class="card"><h2>Right now</h2>
      <div class="list flush">
        <a class="row" href="#/bills?tab=pending"><span>Customers owe you</span><b>${money(customerDue)}</b></a>
        ${overdue ? `<a class="row" href="#/bills?tab=pending"><span>of which overdue (B2B credit)</span><b class="neg">${money(overdue)}</b></a>` : ''}
        <a class="row" href="#/money/purchases"><span>You owe suppliers</span><b>${money(supplierDue)}</b></a>
        ${db.loans.length ? `<a class="row" href="#/money/loans"><span>You owe lenders (loans)</span><b>${money(sum(db.loans, l => Calc.loanStatus(l, db.expenses, today()).left))}</b></a>` : ''}
        <a class="row" href="#/money/stock"><span>Stock on hand, at cost</span><b>${money(stockValue())}</b></a>
      </div></div>`;

  app.onclick = e => {
    if (e.target.closest('[data-act=toggle-untracked]')) { reportUntracked = reportUntracked === 'full' ? 'exclude' : 'full'; reportView(ym, cdb); }
  };
}

function shortMoney(n) {
  if (n >= 10000000) return '₹' + round2(n / 10000000) + 'Cr';
  if (n >= 100000) return '₹' + round2(n / 100000) + 'L';
  if (n >= 1000) return '₹' + round2(n / 1000) + 'k';
  return '₹' + Math.round(n);
}

// ---------- expenses ----------
function expensesView(ym, editId) {
  const ed = editId && db.expenses.find(e => e.id === editId);
  const list = db.expenses.filter(e => e.date.startsWith(ym)).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const total = sum(list, e => e.amount);
  if (!db.expenseCategories.includes('Loan repayment')) db.expenseCategories.push('Loan repayment');
  const cats = db.expenseCategories;
  app.innerHTML = `
    <h1>Expenses</h1>
    ${moneyNav('expenses')}
    ${monthPicker(ym, '/expenses')}
    <div class="stats"><div class="stat big pending"><small>Total spent in ${monthLabel(ym)}</small><b>${money(total)}</b></div></div>

    <form class="card" id="expForm" autocomplete="off">
      <h2>${ed ? 'Edit expense' : 'Add expense'}</h2>
      <div class="grid2">
        <div class="field"><label>Amount (₹)</label><input name="amount" type="number" min="0" step="any" inputmode="decimal" required value="${ed?.amount ?? ''}"></div>
        <div class="field"><label>Date</label><input name="date" type="date" required value="${ed?.date || (ym === thisMonth() ? today() : ym + '-01')}"></div>
      </div>
      <div class="field"><label>Category</label>
        <select name="category">${cats.map(c => `<option ${ed?.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      <div class="field"><label>Note (what was it for?)</label><input name="note" placeholder="e.g. Light bill, Surat trip" value="${esc(ed?.note)}"></div>
      <div class="grid2">
        <div class="field"><label>Paid to</label><input name="paidTo" value="${esc(ed?.paidTo)}"></div>
        <div class="field"><label>Mode</label><select name="mode">${MODES.map(m => `<option ${ed?.mode === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Receipt photo (optional)</label>
        <input type="file" name="photo" accept="image/*" capture="environment">
        ${ed?.img ? '<img class="thumb" data-img="' + ed.img + '" alt="receipt" style="margin-top:8px">' : ''}</div>
      <button class="btn primary block">${ed ? 'Save changes' : 'Add expense'}</button>
      ${ed ? `<button type="button" class="btn block" data-act="cancel">Cancel</button><button type="button" class="btn danger block" data-act="del" style="margin-top:8px">Delete this expense</button>` : ''}
      <details class="more-cats"><summary>Add a new category</summary>
        <div class="add-row" style="margin-top:8px"><input id="newCat" placeholder="e.g. Insurance"><button type="button" class="btn" data-act="add-cat">Add</button></div></details>
    </form>

    <h2>${list.length} entries</h2>
    <div class="list">${list.length ? list.map(e => `<a class="row" href="#/money/expenses?m=${ym}&edit=${e.id}">
      <div><strong>${esc(e.note || e.category)}</strong><small>${fmtDate(e.date)} · ${esc(e.category)}${e.paidTo ? ' · ' + esc(e.paidTo) : ''}${e.img ? ' · 📎' : ''}</small></div>
      <div class="amt">${money(e.amount)}</div></a>`).join('') : '<div class="empty">No expenses this month</div>'}</div>`;

  const f = $('#expForm');
  f.onsubmit = async e => {
    e.preventDefault();
    const amount = parseFloat(f.amount.value);
    if (!(amount > 0)) return toast('Enter the amount');
    const data = { amount, date: f.date.value, category: f.category.value, note: f.note.value.trim(), paidTo: f.paidTo.value.trim(), mode: f.mode.value };
    const file = f.photo.files[0];
    if (file) {
      try { const id = uid(); await putImage(id, await compressImage(file), 'admin'); data.img = id; } catch (err) { return toast('Could not use that photo'); }
    }
    if (ed) { if (data.img && ed.img) deleteImages([ed.img]); Object.assign(ed, data); }
    else db.expenses.push({ id: uid(), createdAt: Date.now(), ...data });
    save();
    toast(ed ? 'Expense updated' : 'Expense added');
    goTo(`#/money/expenses?m=${data.date.slice(0, 7)}`);
  };
  app.onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'cancel') goTo(`#/money/expenses?m=${ym}`);
    else if (act === 'del' && confirm('Delete this expense?')) {
      if (ed.img) deleteImages([ed.img]);
      db.expenses = db.expenses.filter(x => x.id !== ed.id);
      save();
      goTo(`#/money/expenses?m=${ym}`);
    } else if (act === 'add-cat') {
      const name = $('#newCat').value.trim();
      if (!name) return;
      if (cats.some(c => c.toLowerCase() === name.toLowerCase())) return toast('Category already exists');
      db.expenseCategories.push(name);
      save();
      expensesView(ym, editId);
    }
  };
  loadImages();
}

// ---------- stock ----------
function stockView() {
  const admin = isAdmin();
  const list = [...db.products].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const low = list.filter(p => p.qty <= p.lowStockAt);
  app.innerHTML = `
    <h1>Stock</h1>
    ${admin ? moneyNav('stock') : ''}
    <div class="stats">
      <div class="stat"><small>Products</small><b>${list.length}</b></div>
      <div class="stat ${low.length ? 'pending' : ''}"><small>Running low</small><b>${low.length}</b></div>
      ${admin ? `<div class="stat big"><small>Stock value at cost</small><b>${money(stockValue())}</b></div>` : ''}
    </div>
    ${admin ? `<form class="card" id="prodForm" autocomplete="off">
      <h2>Add a product</h2>
      <div class="field"><label>Name</label><input name="name" required placeholder="e.g. Titan Neo watch"></div>
      <div class="grid2">
        <div class="field"><label>Category</label><select name="category">${db.categories.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
        <div class="field"><label>Selling price (₹)</label><input name="price" type="number" min="0" step="any" required></div>
        <div class="field"><label>Opening stock (qty)</label><input name="qty" type="number" min="0" step="any" placeholder="0"></div>
        <div class="field"><label>Cost per piece (₹)</label><input name="cost" type="number" min="0" step="any" placeholder="what you paid"></div>
      </div>
      <button class="btn primary block">Add product</button>
    </form>` : ''}
    <input class="search" id="q" type="search" placeholder="Search products…">
    <div id="plist"></div>`;

  const draw = () => {
    const term = $('#q').value.trim().toLowerCase();
    const rows = list.filter(p => !term || p.name.toLowerCase().includes(term) || p.category.toLowerCase().includes(term));
    $('#plist').innerHTML = rows.length ? `<div class="list">${rows.map(p => {
      const cost = admin ? Calc.unitCostAt(p.id, today(), db.purchases) : null;
      const margin = cost != null && p.sellPrice ? Math.round((p.sellPrice - cost) / p.sellPrice * 1000) / 10 : null;
      return `<div class="row"><div><strong>${esc(p.name)}</strong>
        <small>${esc(p.category)} · sells ${money(p.sellPrice)}${admin ? (cost != null ? ` · cost ${money(Math.round(cost))} · ${margin}% margin` : ' · no cost yet') : ''}</small></div>
        <div class="amt ${p.qty <= 0 ? 'neg' : ''}">${p.qty <= 0 ? 'Out' : p.qty}<br>
          ${p.qty > 0 && p.qty <= p.lowStockAt ? '<span class="badge pending">Low</span>' : ''}
          ${admin ? `<button class="btn small" data-act="adjust" data-id="${p.id}">Adjust</button>` : ''}</div></div>`;
    }).join('')}</div>` : '<div class="list"><div class="empty">No products yet</div></div>';
  };
  $('#q').oninput = draw;
  draw();

  if (!admin) { app.onclick = null; return; }
  $('#prodForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    const name = f.name.value.trim();
    if (db.products.some(p => p.name.toLowerCase() === name.toLowerCase())) return toast('That product already exists');
    const qty = parseFloat(f.qty.value) || 0, cost = parseFloat(f.cost.value) || 0;
    const p = { id: uid(), name, category: f.category.value, sellPrice: parseFloat(f.price.value) || 0, qty: 0, lowStockAt: 3 };
    db.products.push(p);
    if (qty > 0) {
      if (!cost) return toast('Enter the cost per piece for the opening stock');
      p.qty = qty;
      db.purchases.push({ id: uid(), date: today(), supplier: 'Opening stock', lines: [{ productId: p.id, name, qty, unitCost: cost }], amount: qty * cost, paid: qty * cost, note: 'Opening stock', createdAt: Date.now() });
    }
    save();
    toast('Product added');
    stockView();
  };
  app.onclick = e => {
    const btn = e.target.closest('[data-act=adjust]');
    if (!btn) return;
    const p = productOf(btn.dataset.id);
    const v = prompt(`${p.name}: how many are in stock now? (counted today)`, p.qty);
    if (v === null) return;
    const n = parseFloat(v);
    if (isNaN(n) || n < 0) return toast('Enter a number');
    p.qty = n;
    save();
    stockView();
  };
}

// ---------- purchases ----------
function purchasesView() {
  const list = [...db.purchases].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const owed = sum(list, p => Math.max(0, p.amount - (p.paid || 0)));
  const bySupplier = {};
  list.forEach(p => { const d = p.amount - (p.paid || 0); if (d > 0) bySupplier[p.supplier] = (bySupplier[p.supplier] || 0) + d; });
  const suppliers = [...new Set(db.purchases.map(p => p.supplier).filter(s => s && s !== 'Opening stock'))];
  app.innerHTML = `
    <h1>Purchases</h1>
    ${moneyNav('purchases')}
    <div class="stats"><div class="stat big pending"><small>You owe suppliers</small><b>${money(owed)}</b></div></div>
    ${Object.keys(bySupplier).length ? `<div class="card"><h2>Pending by supplier</h2><div class="list flush">${Object.entries(bySupplier).map(([s, d]) =>
      `<div class="row"><span>${esc(s)}</span><span><b>${money(d)}</b> <button class="btn small" data-act="pay-supplier" data-s="${esc(s)}">Pay</button></span></div>`).join('')}</div></div>` : ''}

    <form class="card" id="purForm" autocomplete="off">
      <h2>Add a purchase</h2>
      <div class="grid2">
        <div class="field"><label>Supplier</label><input name="supplier" list="supList" required></div>
        <div class="field"><label>Date</label><input name="date" type="date" required value="${today()}"></div>
      </div>
      <datalist id="supList">${suppliers.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      <datalist id="prodList">${db.products.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>
      <table class="bill-table"><thead><tr><th>Item</th><th>Qty</th><th>Cost each</th><th></th></tr></thead><tbody id="lines"></tbody></table>
      <button type="button" class="btn" data-act="add-line">+ Add item</button>
      <div class="totals" id="purTotal"></div>
      <div class="grid2">
        <div class="field"><label>Paid now (₹)</label><input name="paid" type="number" min="0" step="any" placeholder="full amount if blank"></div>
        <div class="field"><label>Note</label><input name="note"></div>
      </div>
      <button class="btn primary block">Save purchase (adds to stock)</button>
    </form>

    <h2>History</h2>
    <div class="list">${list.length ? list.map(p => { const d = p.amount - (p.paid || 0);
      return `<div class="row"><div><strong>${esc(p.supplier)}</strong><small>${fmtDate(p.date)} · ${p.lines.map(l => `${esc(l.name)} ×${l.qty}`).join(', ')}</small></div>
        <div class="amt">${money(p.amount)}<br>${d > 0 ? `<span class="badge pending">Owe ${money(d)}</span>` : '<span class="badge paid">Paid</span>'}
        <button class="icon-btn" data-act="del-pur" data-id="${p.id}" aria-label="Delete purchase">✕</button></div></div>`; }).join('') : '<div class="empty">No purchases yet</div>'}</div>`;

  const lines = $('#lines');
  const lineRow = () => `<tr class="pline"><td><input name="lname" list="prodList" placeholder="Item" required></td>
    <td><input name="lqty" class="qty" type="number" min="0" step="any" inputmode="decimal" placeholder="1"></td>
    <td><input name="lcost" type="number" min="0" step="any" inputmode="decimal" placeholder="0"></td>
    <td><button type="button" class="icon-btn" data-act="del-line" aria-label="Remove">✕</button></td></tr>`;
  lines.innerHTML = lineRow();
  const readLines = () => $$('.pline', lines).map(r => {
    const name = $('[name=lname]', r).value.trim();
    const p = db.products.find(x => x.name.toLowerCase() === name.toLowerCase());
    return { productId: p?.id, name: p?.name || name, qty: parseFloat($('[name=lqty]', r).value) || 1, unitCost: parseFloat($('[name=lcost]', r).value) || 0 };
  }).filter(l => l.name);
  const retotal = () => { $('#purTotal').innerHTML = `<div class="t-row grand"><span>Total</span><span>${money(sum(readLines(), l => l.qty * l.unitCost))}</span></div>`; };
  retotal();
  $('#purForm').oninput = retotal;

  $('#purForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    const ls = readLines();
    if (!ls.length) return toast('Add at least one item');
    if (ls.some(l => !l.unitCost)) return toast('Enter the cost of each item');
    // unknown names become new products so stock and cost are tracked
    ls.forEach(l => {
      if (l.productId) return;
      const p = { id: uid(), name: l.name, category: 'Other', sellPrice: 0, qty: 0, lowStockAt: 3 };
      if (!db.categories.includes('Other')) db.categories.push('Other');
      db.products.push(p);
      l.productId = p.id;
    });
    const amount = round2(sum(ls, l => l.qty * l.unitCost));
    const paid = f.paid.value === '' ? amount : Math.min(parseFloat(f.paid.value) || 0, amount);
    ls.forEach(l => { productOf(l.productId).qty = round2(productOf(l.productId).qty + l.qty); });
    db.purchases.push({ id: uid(), date: f.date.value, supplier: f.supplier.value.trim(), lines: ls, amount, paid, note: f.note.value.trim(), createdAt: Date.now() });
    save();
    toast('Purchase saved, stock updated');
    purchasesView();
  };
  app.onclick = e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'add-line') lines.insertAdjacentHTML('beforeend', lineRow());
    else if (act === 'del-line') { btn.closest('tr').remove(); if (!$$('.pline', lines).length) lines.innerHTML = lineRow(); retotal(); }
    else if (act === 'del-pur' && confirm('Delete this purchase? Stock will go back down.')) {
      const p = db.purchases.find(x => x.id === btn.dataset.id);
      p.lines.forEach(l => { const pr = l.productId && productOf(l.productId); if (pr) pr.qty = round2(Math.max(0, pr.qty - l.qty)); });
      db.purchases = db.purchases.filter(x => x !== p);
      save();
      purchasesView();
    } else if (act === 'pay-supplier') {
      const s = btn.dataset.s;
      const due = sum(db.purchases.filter(p => p.supplier === s), p => Math.max(0, p.amount - (p.paid || 0)));
      const v = prompt(`Pay ${s}: how much? (owed ${money(due)})`, due);
      let amt = Math.min(parseFloat(v) || 0, due);
      if (amt <= 0) return;
      db.purchases.filter(p => p.supplier === s).sort((a, b) => a.date.localeCompare(b.date)).forEach(p => {
        const d = p.amount - (p.paid || 0);
        const pay = Math.min(d, amt);
        if (pay > 0) { p.paid = round2((p.paid || 0) + pay); amt -= pay; }
      });
      save();
      toast('Payment recorded');
      purchasesView();
    }
  };
}

// ---------- staff and salary ----------
function staffView(ym) {
  const exp = db.expenses;
  const rows = db.staff.filter(s => s.active !== false).map(s => ({ s, m: Calc.staffMonth(s, ym, exp) }));
  const totalDue = sum(rows, x => x.m.due), totalPaid = sum(rows, x => x.m.paid + x.m.advances + x.m.bonus);
  app.innerHTML = `
    <h1>Staff and salary</h1>
    ${moneyNav('staff')}
    ${monthPicker(ym, '/staff')}
    <div class="stats">
      <div class="stat"><small>Salary this month</small><b>${money(totalDue)}</b></div>
      <div class="stat paid"><small>Paid so far</small><b>${money(totalPaid)}</b></div>
    </div>
    <div class="list">${rows.length ? rows.map(({ s, m }) => `<div class="row staff-row">
      <div><strong>${esc(s.name)}</strong><small>${esc(s.role || 'Staff')} · ${money(s.monthlySalary)}/month</small>
        <small>Paid ${money(m.paid)}${m.advances ? ` · advance ${money(m.advances)}` : ''}${m.bonus ? ` · bonus ${money(m.bonus)}` : ''}</small></div>
      <div class="amt">${m.balance > 0 ? `<span class="badge pending">Due ${money(m.balance)}</span>` : '<span class="badge paid">Settled</span>'}<br>
        <button class="btn small primary" data-act="pay" data-id="${s.id}">Pay</button></div></div>`).join('') : '<div class="empty">Add your staff below</div>'}</div>

    <form class="card" id="payForm" hidden>
      <h2 id="payTitle">Pay</h2>
      <input type="hidden" name="staffId">
      <div class="grid2">
        <div class="field"><label>Type</label><select name="kind"><option value="salary">Salary</option><option value="advance">Advance</option><option value="bonus">Bonus</option></select></div>
        <div class="field"><label>Amount (₹)</label><input name="amount" type="number" min="0" step="any" required></div>
        <div class="field"><label>Date</label><input name="date" type="date" value="${today()}" required></div>
        <div class="field"><label>Mode</label><select name="mode">${MODES.map(m => `<option>${m}</option>`).join('')}</select></div>
      </div>
      <p class="muted" style="margin-top:0">This is added to Expenses under Salaries and counts in the monthly report.</p>
      <button class="btn primary block">Record payment</button>
    </form>

    <form class="card" id="staffForm" autocomplete="off">
      <h2>Add staff</h2>
      <div class="field"><label>Name</label><input name="name" required></div>
      <div class="grid2">
        <div class="field"><label>Role</label><input name="role" placeholder="e.g. Salesman"></div>
        <div class="field"><label>Monthly salary (₹)</label><input name="salary" type="number" min="0" step="any" required></div>
      </div>
      <button class="btn primary block">Add</button>
    </form>`;

  $('#staffForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    db.staff.push({ id: uid(), name: f.name.value.trim(), role: f.role.value.trim(), monthlySalary: parseFloat(f.salary.value) || 0, joinDate: today(), active: true });
    save();
    staffView(ym);
  };
  $('#payForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    const s = db.staff.find(x => x.id === f.staffId.value);
    const amount = parseFloat(f.amount.value);
    if (!(amount > 0)) return toast('Enter the amount');
    const kind = f.kind.value;
    db.expenses.push({ id: uid(), date: f.date.value, category: 'Salaries', amount, kind, staffId: s.id, paidTo: s.name, mode: f.mode.value,
      note: `${s.name}, ${kind}${kind === 'salary' ? ' for ' + monthLabel(ym) : ''}`, createdAt: Date.now() });
    save();
    toast('Payment recorded');
    staffView(ym);
  };
  app.onclick = e => {
    const btn = e.target.closest('[data-act=pay]');
    if (!btn) return;
    const s = db.staff.find(x => x.id === btn.dataset.id);
    const f = $('#payForm');
    f.hidden = false;
    f.staffId.value = s.id;
    f.amount.value = Math.max(0, Calc.staffMonth(s, ym, exp).balance) || '';
    $('#payTitle').textContent = `Pay ${s.name}`;
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
}

// ---------- loans ----------
// Repayments are saved as expenses (category "Loan repayment", linked by loanId), so they reduce profit in the monthly report.
function loansView() {
  const t = today();
  const rows = db.loans.map(l => ({ l, st: Calc.loanStatus(l, db.expenses, t) }));
  const active = rows.filter(x => x.st.left > 0);
  const totalLeft = sum(rows, x => x.st.left);
  const dueNow = sum(active.filter(x => x.st.emi && x.st.paidThisMonth < x.st.emi - 0.5 && x.l.date.slice(0, 7) !== thisMonth()), x => x.st.emi - x.st.paidThisMonth);
  const emis = sum(active, x => x.st.emi);
  const lastRent = db.expenses.filter(e => e.category === 'Rent').sort((a, b) => b.date.localeCompare(a.date))[0]?.amount || 0;
  const salaries = sum(db.staff.filter(s => s.active !== false), s => s.monthlySalary);
  const commit = emis + lastRent + salaries;
  const next3 = [0, 1, 2].map(i => ({ ym: shiftMonth(thisMonth(), i), amt: sum(active, x => x.st.left >= x.st.emi * i ? Math.min(x.st.emi, Math.max(0, x.st.left - x.st.emi * i)) : 0) }));

  app.innerHTML = `
    <h1>Loans</h1>
    ${moneyNav('loans')}
    <div class="stats">
      <div class="stat big ${totalLeft ? 'pending' : 'paid'}"><small>Total you still owe</small><b>${money(totalLeft)}</b></div>
      <div class="stat"><small>EMIs per month</small><b>${money(emis)}</b></div>
      <div class="stat ${dueNow ? 'loss' : 'paid'}"><small>Due this month</small><b>${money(dueNow)}</b></div>
    </div>

    ${active.length ? `<div class="card"><h2>What is needed</h2>
      <div class="list flush">
        ${next3.map(n => `<div class="row"><span>EMIs in ${monthLabel(n.ym)}</span><b>${money(n.amt)}</b></div>`).join('')}
        <div class="row"><span>Fixed costs every month</span><b>${money(commit)}</b></div>
        <div class="row"><small>EMIs ${money(emis)} + rent ${money(lastRent)} + salaries ${money(salaries)}</small><span></span></div>
      </div>
      <p class="muted" style="margin:8px 0 0">Your sales must cover ${money(commit)} a month, before any stock, light bill or other costs.</p></div>` : ''}

    <div class="list-gap">${rows.length ? rows.map(({ l, st }) => `<div class="card loan">
      <div class="card-head"><h2 style="margin:0">${esc(l.lender)}</h2>
        ${st.left <= 0 ? '<span class="badge paid">Cleared</span>' : st.overdue ? '<span class="badge overdue">EMI overdue</span>' : '<span class="badge pending">Running</span>'}</div>
      <div class="bar" style="margin-top:10px"><div class="bar-label"><span>Repaid ${money(st.paid)} of ${money(st.payable)}</span><b>${Math.round(st.paid / st.payable * 100)}%</b></div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, st.paid / st.payable * 100)}%"></div></div></div>
      <div class="loan-grid">
        <div><small>Left to pay</small><b>${money(st.left)}</b></div>
        <div><small>EMI</small><b>${st.emi ? money(st.emi) : '-'}</b></div>
        <div><small>EMIs left</small><b>${st.monthsLeft ?? '-'}</b></div>
        <div><small>Next due</small><b>${st.nextDue ? fmtDate(st.nextDue) : '-'}</b></div>
      </div>
      <small class="muted">Taken ${fmtDate(l.date)}: ${money(l.amount)}${l.totalPayable && l.totalPayable !== l.amount ? `, ${money(l.totalPayable)} to repay in total` : ''}${l.note ? ' · ' + esc(l.note) : ''}</small>
      <div class="actions" style="margin:10px 0 0">
        ${st.left > 0 ? `<button class="btn primary" data-act="pay" data-id="${l.id}">Pay EMI</button>` : ''}
        <button class="btn" data-act="history" data-id="${l.id}">History</button>
        ${st.paid === 0 ? `<button class="btn danger" data-act="del" data-id="${l.id}">Delete</button>` : ''}
      </div>
      <div class="list flush" id="hist-${l.id}" hidden>${db.expenses.filter(e => e.loanId === l.id).sort((a, b) => b.date.localeCompare(a.date)).map(e =>
        `<a class="row" href="#/money/expenses?m=${e.date.slice(0, 7)}&edit=${e.id}"><span>${fmtDate(e.date)} · ${esc(e.mode || '')}</span><b>${money(e.amount)}</b></a>`).join('') || '<div class="empty">No payments yet</div>'}</div>
    </div>`).join('') : '<div class="list"><div class="empty">No loans recorded</div></div>'}</div>

    <form class="card" id="payForm" hidden>
      <h2 id="payTitle">Pay EMI</h2>
      <input type="hidden" name="loanId">
      <div class="grid2">
        <div class="field"><label>Amount (₹)</label><input name="amount" type="number" min="0" step="any" required></div>
        <div class="field"><label>Date</label><input name="date" type="date" value="${t}" required></div>
      </div>
      <div class="field"><label>Mode</label><select name="mode">${MODES.map(m => `<option>${m}</option>`).join('')}</select></div>
      <p class="muted" style="margin-top:0">This is added to Expenses as "Loan repayment" and counts against profit in the monthly report.</p>
      <button class="btn primary block">Record payment</button>
    </form>

    <form class="card" id="loanForm" autocomplete="off">
      <h2>Add a loan</h2>
      <div class="field"><label>Lender</label><input name="lender" required placeholder="e.g. HDFC Bank, relative"></div>
      <div class="grid2">
        <div class="field"><label>Amount you took (₹)</label><input name="amount" type="number" min="0" step="any" required></div>
        <div class="field"><label>Total to repay (₹)</label><input name="payable" type="number" min="0" step="any" placeholder="amount + interest"></div>
        <div class="field"><label>EMI per month (₹)</label><input name="emi" type="number" min="0" step="any"></div>
        <div class="field"><label>EMI day of month</label><input name="day" type="number" min="1" max="28" placeholder="e.g. 5"></div>
      </div>
      <div class="field"><label>Date taken</label><input name="date" type="date" value="${t}" required></div>
      <div class="field"><label>Note</label><input name="note"></div>
      <p class="muted" style="margin-top:0">If you leave "Total to repay" empty, the amount you took is used. Enter the full figure, interest included, if you know it.</p>
      <button class="btn primary block">Add loan</button>
    </form>`;

  $('#loanForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    const amount = parseFloat(f.amount.value) || 0;
    if (!(amount > 0)) return toast('Enter the loan amount');
    const payable = parseFloat(f.payable.value) || amount;
    if (payable < amount) return toast('Total to repay cannot be less than the amount taken');
    db.loans.push({ id: uid(), lender: f.lender.value.trim(), amount, totalPayable: payable, emi: parseFloat(f.emi.value) || 0,
      emiDay: parseInt(f.day.value, 10) || 1, date: f.date.value, note: f.note.value.trim(), createdAt: Date.now() });
    save();
    toast('Loan added');
    loansView();
  };
  $('#payForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    const l = db.loans.find(x => x.id === f.loanId.value);
    const amount = parseFloat(f.amount.value);
    if (!(amount > 0)) return toast('Enter the amount');
    if (!db.expenseCategories.includes('Loan repayment')) db.expenseCategories.push('Loan repayment');
    db.expenses.push({ id: uid(), date: f.date.value, category: 'Loan repayment', amount, loanId: l.id, paidTo: l.lender, mode: f.mode.value,
      note: `${l.lender}, EMI`, createdAt: Date.now() });
    save();
    toast('Payment recorded');
    loansView();
  };
  app.onclick = e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const l = db.loans.find(x => x.id === btn.dataset.id);
    if (act === 'pay') {
      const f = $('#payForm');
      f.hidden = false;
      f.loanId.value = l.id;
      f.amount.value = Math.min(l.emi || 0, Calc.loanStatus(l, db.expenses, t).left) || '';
      $('#payTitle').textContent = `Pay ${l.lender}`;
      f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (act === 'history') {
      const h = $('#hist-' + l.id);
      h.hidden = !h.hidden;
    } else if (act === 'del' && confirm('Delete this loan?')) {
      db.loans = db.loans.filter(x => x.id !== l.id);
      save();
      loansView();
    }
  };
}
