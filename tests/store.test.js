const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

// Load store.js and sample.js into a sandbox with a fake localStorage (no DOM needed).
function sandbox() {
  const mem = {};
  const ctx = { localStorage: { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } }, console };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(`const localISO = d => { const z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };`, ctx);
  for (const f of ['store.js', 'sample.js']) vm.runInContext(fs.readFileSync(__dirname + '/../' + f, 'utf8'), ctx, { filename: f });
  return ctx;
}
const run = (ctx, code) => vm.runInContext(code, ctx);

async function demoShop() {
  const ctx = sandbox();
  await run(ctx, 'Store.init()');
  await run(ctx, `(async () => {
    const full = emptyDb(); Object.assign(full, makeSampleData(1));
    await Store.setupShop({ shopName: 'Demo', name: 'Owner', email: 'owner@demo.com', password: 'demo123', db: full });
    await Store.seedDemoUsers('Demo');
    await Store.signOut();
  })()`);
  return ctx;
}

test('employee view has no purchases, expenses, staff or expense categories', async () => {
  const ctx = await demoShop();
  await run(ctx, `Store.signIn('rahul@demo.com', 'demo123')`);
  const d = JSON.parse(run(ctx, 'JSON.stringify(Store.loadDb())'));
  assert.strictEqual(d.purchases.length, 0);
  assert.strictEqual(d.expenses.length, 0);
  assert.strictEqual(d.staff.length, 0);
  assert.strictEqual(d.expenseCategories.length, 0);
  assert.strictEqual(d.loans.length, 0);
  assert.ok(d.bills.length > 100 && d.products.length === 18);
  // and no cost price anywhere on a bill or product
  const leaked = JSON.stringify(d).match(/unitCost|costPrice|"cost"/);
  assert.strictEqual(leaked, null);
});

test('admin view has everything', async () => {
  const ctx = await demoShop();
  await run(ctx, `Store.signIn('owner@demo.com', 'demo123')`);
  const d = JSON.parse(run(ctx, 'JSON.stringify(Store.loadDb())'));
  assert.ok(d.purchases.length > 0 && d.expenses.length > 0 && d.staff.length === 3 && d.loans.length === 2);
});

test('employee sync cannot change expenses or product prices, only stock quantity', async () => {
  const ctx = await demoShop();
  await run(ctx, `Store.signIn('rahul@demo.com', 'demo123')`);
  run(ctx, `(() => { const d = Store.loadDb(); d.expenses.push({ id: 'x', amount: 1, date: '2026-01-01', category: 'Rent' });
    d.products[0].sellPrice = 1; d.products[0].qty = 42; Store.sync(d); })()`);
  await run(ctx, 'Store.signOut()');
  await run(ctx, `Store.signIn('owner@demo.com', 'demo123')`);
  const d = JSON.parse(run(ctx, 'JSON.stringify(Store.loadDb())'));
  assert.ok(!d.expenses.some(e => e.id === 'x'));
  assert.notStrictEqual(d.products[0].sellPrice, 1);
  assert.strictEqual(d.products[0].qty, 42);
});

test('switched-off employee cannot sign in', async () => {
  const ctx = await demoShop();
  await run(ctx, `Store.signIn('owner@demo.com', 'demo123')`);
  const uid = JSON.parse(run(ctx, 'JSON.stringify(Store.listUsers())'.replace('Store.listUsers()', '0')) ?? 'null');
  const users = await run(ctx, 'Store.listUsers()');
  const rahul = users.find(u => u.email === 'rahul@demo.com');
  await run(ctx, `Store.setActive('${rahul.uid}', false)`);
  await run(ctx, 'Store.signOut()');
  await assert.rejects(run(ctx, `Store.signIn('rahul@demo.com', 'demo123')`), /switched off/);
  await assert.rejects(run(ctx, `Store.signIn('rahul@demo.com', 'wrong')`), /Wrong email or password/);
});

test('sample data: every business invoice has GST, stock is never negative, loss months exist', () => {
  const ctx = sandbox();
  const d = JSON.parse(run(ctx, 'JSON.stringify(makeSampleData(1))'));
  const biz = new Set(d.customers.filter(c => c.type === 'business').map(c => c.id));
  d.bills.filter(b => biz.has(b.customerId)).forEach(b => assert.ok(b.gst && b.docType === 'invoice'));
  d.products.forEach(p => assert.ok(p.qty >= 0));
  const C = require('../calc.js');
  const nets = [];
  for (let i = 0; i < 13; i++) { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() - i); nets.push(C.monthReport(x.toISOString().slice(0, 7), d).net); }
  assert.ok(nets.some(n => n < 0) && nets.some(n => n > 0));
});
