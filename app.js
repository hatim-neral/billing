'use strict';

// ---------- storage ----------
// Data lives in `db` in memory; Store (store.js / store-firebase.js) loads it and saves changes.
const MODES = ['Cash', 'UPI', 'Card', 'Other'];

let db = emptyDb();
function save() { Store.sync(db); }
const isAdmin = () => Store.session?.role === 'admin';

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = n => Math.round(n * 100) / 100;
const money = n => '₹' + round2(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const sum = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0);
const normPhone = p => String(p || '').replace(/\D/g, '').slice(-10);

function localISO(d) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
const today = () => localISO(new Date());
const fmtDate = iso => new Date(iso + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const cust = id => db.customers.find(c => c.id === id);
const findBill = id => db.bills.find(b => b.id === id);
const billSubtotal = b => sum(b.items, i => i.qty * i.price);
const billTaxable = b => Math.max(0, billSubtotal(b) - (b.discount || 0));
const billTax = b => b.gst && b.gst.rate > 0 && b.gst.mode !== 'none' ? round2(billTaxable(b) * b.gst.rate / 100) : 0;
const billTotal = b => round2(billTaxable(b) + billTax(b));
const productOf = id => db.products.find(p => p.id === id);
// Move stock for a bill's linked items: sign +1 = sold (deduct), -1 = give back.
function adjustStock(items, sign) {
  (items || []).forEach(i => { const p = i.productId && productOf(i.productId); if (p) p.qty = round2(p.qty - sign * i.qty); });
}
const isBiz = c => c?.type === 'business';
const canEditBill = b => isAdmin() || b.createdBy === Store.session?.uid;
const billPaid = b => sum(b.payments, p => p.amount);
const billDue = b => Math.max(0, round2(billTotal(b) - billPaid(b)));
const isPending = b => billDue(b) > 0;
function dueDate(b) {
  const d = new Date(b.date + 'T00:00');
  d.setDate(d.getDate() + (cust(b.customerId)?.creditDays || 0));
  return localISO(d);
}
const isOverdue = b => isPending(b) && cust(b.customerId)?.creditDays > 0 && dueDate(b) < today();
const byNewest = (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.no - a.no;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

// Load a CDN script once, only when a feature needs it.
const scriptLoads = {};
function loadScript(src) {
  return scriptLoads[src] ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => { delete scriptLoads[src]; reject(new Error('Could not load ' + src)); };
    document.head.appendChild(s);
  });
}
const QR_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
const SHOT_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';

const AVATAR_HUES = [152, 210, 265, 335, 25, 185];
function avatar(name = '') {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<span class="avatar" style="--h:${AVATAR_HUES[h % AVATAR_HUES.length]}" aria-hidden="true">${esc(initials)}</span>`;
}

function dayLabel(iso) {
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (iso === today()) return 'Today';
  if (iso === localISO(y)) return 'Yesterday';
  const d = new Date(iso + 'T00:00');
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-IN', opts);
}

function animateNumber(el, target) {
  if (!el || !target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now();
  const step = now => {
    const p = Math.min(1, (now - t0) / 700);
    el.textContent = money(Math.round(target * (1 - (1 - p) ** 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function periodStart(p) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (p === 'all') return null;
  if (p === 'week') d.setDate(d.getDate() - 6);
  else if (p === 'month') d.setDate(1);
  else d.setMonth(d.getMonth() - parseInt(p, 10));
  return localISO(d);
}

function billRow(b, showCustomer = true) {
  const c = cust(b.customerId);
  const due = billDue(b);
  const items = b.items.map(i => i.name || i.category).join(', ');
  return `<a class="row" href="#/bill/${b.id}">
    <div class="who">${showCustomer ? avatar(c?.name) : ''}<div>
      <strong>${showCustomer ? esc(c?.name || 'Unknown') : esc(items)}</strong>
      <small>#${b.no} · ${fmtDate(b.date)}${showCustomer ? ' · ' + esc(items) : ''}</small>
    </div></div>
    <div class="amt">${money(billTotal(b))}<br>
      ${due > 0 ? `<span class="badge ${isOverdue(b) ? 'overdue' : 'pending'}">${isOverdue(b) ? 'Overdue ' : 'Due '}${money(due)}</span>` : '<span class="badge paid">Paid</span>'}
    </div>
  </a>`;
}

function billList(bills, showCustomer = true) {
  if (!bills.length) return '<div class="list"><div class="empty">No bills here</div></div>';
  return `<div class="list">${bills.map(b => billRow(b, showCustomer)).join('')}</div>`;
}

function tabs(base, current) {
  return `<div class="tabs">${['pending', 'paid', 'all'].map(t =>
    `<a href="${base}tab=${t}" class="${t === current ? 'active' : ''}">${t[0].toUpperCase() + t.slice(1)}</a>`).join('')}</div>`;
}
const filterTab = (bills, tab) => tab === 'all' ? bills : bills.filter(b => (tab === 'pending') === isPending(b));

// ---------- product photos ----------
// Photos live in IndexedDB (localStorage is too small); bill items keep only the photo id.
const imgDB = new Promise((resolve, reject) => {
  const req = indexedDB.open('billbook-images', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('images');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
function imgStore(mode, fn) {
  return imgDB.then(d => new Promise((resolve, reject) => {
    const tx = d.transaction('images', mode);
    const out = fn(tx.objectStore('images'));
    tx.oncomplete = () => resolve(typeof out === 'function' ? out() : out?.result);
    tx.onerror = () => reject(tx.error);
  }));
}
// One place for photo storage: local = IndexedDB, live = Firestore (so Firebase Storage can replace it later).
// `scope: 'admin'` photos (receipts) are never readable by employees.
const putImage = (id, blob, scope = 'sales') => Store.cloud ? Store.putPhoto(id, blob, scope) : imgStore('readwrite', s => s.put(blob, id));
const getImage = id => Store.cloud ? Store.getPhoto(id) : imgStore('readonly', s => s.get(id));
const deleteImages = ids => ids.length && (Store.cloud ? Store.deletePhotos(ids) : imgStore('readwrite', s => ids.forEach(id => s.delete(id))));
const clearImages = () => Store.cloud ? Promise.resolve() : imgStore('readwrite', s => s.clear());
const allImages = () => Store.cloud ? Promise.resolve([]) : imgStore('readonly', s => {
  const keys = s.getAllKeys(), vals = s.getAll();
  return () => keys.result.map((k, i) => [k, vals.result[i]]);
});
const billImageIds = b => b.items.map(i => i.img).filter(Boolean);

// Shrink camera photos (often 3-5MB) to ~800px JPEGs before storing.
async function compressImage(file, max = Store.cloud ? 640 : 800) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', Store.cloud ? 0.6 : 0.75));
}

const imgUrls = {};
async function loadImages(root = app) {
  for (const el of $$('img[data-img]', root)) {
    const id = el.dataset.img;
    if (!imgUrls[id]) {
      const blob = await getImage(id).catch(() => null);
      if (!blob) continue;
      imgUrls[id] = URL.createObjectURL(blob);
    }
    el.src = imgUrls[id];
  }
}

function showImage(src) {
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.innerHTML = `<img src="${src}" alt="">`;
  box.onclick = () => box.remove();
  document.body.appendChild(box);
}

// Bottom sheet of choices, e.g. [['Take photo', fn], ...]
function actionSheet(choices) {
  const sheet = document.createElement('div');
  sheet.className = 'sheet-backdrop';
  sheet.innerHTML = `<div class="sheet">
    ${choices.map(([label], i) => `<button type="button" class="btn block${label.startsWith('Remove') ? ' danger' : ''}" data-i="${i}">${label}</button>`).join('')}
    <button type="button" class="btn block" data-i="-1">Cancel</button>
  </div>`;
  sheet.onclick = e => {
    const b = e.target.closest('[data-i]');
    if (!b && e.target !== sheet) return;
    sheet.remove();
    if (b && +b.dataset.i >= 0) choices[+b.dataset.i][1]();
  };
  document.body.appendChild(sheet);
}

const blobToDataURL = blob => new Promise(resolve => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.readAsDataURL(blob);
});

const CAMERA_ICON = '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/></svg>';

// ---------- views ----------
let homePeriod = 'month';

function monthlySales(months = 6) {
  const now = new Date();
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ key: localISO(m).slice(0, 7), label: m.toLocaleDateString('en-IN', { month: 'short' }), year: m.getFullYear(), total: 0 });
  }
  const idx = Object.fromEntries(out.map((m, i) => [m.key, i]));
  db.bills.forEach(b => {
    const i = idx[b.date.slice(0, 7)];
    if (i !== undefined) out[i].total += billTotal(b);
  });
  return out;
}

// Bar per month; tap/hover shows the amount, the current month is always labelled.
function salesChart(data) {
  const max = Math.max(...data.map(m => m.total), 1);
  return `<div class="chart">${data.map((m, i) => {
    const current = i === data.length - 1;
    const h = m.total ? Math.max((m.total / max) * 100, 2) : 0;
    return `<button type="button" class="col${current ? ' current' : ''}" aria-label="${m.label} ${m.year}: ${money(m.total)}${current ? ' so far' : ''}">
      <span class="plot"><span class="bar-v" style="height:${h}%"><span class="tip">${money(m.total)}</span></span></span>
      <span class="col-label">${m.label}</span>
    </button>`;
  }).join('')}</div>`;
}

function homeView(animate = false) {
  const periods = [['week', '7 Days'], ['month', 'This Month'], ['3', '3 Months'], ['6', '6 Months'], ['12', '12 Months'], ['all', 'Lifetime']];
  const start = periodStart(homePeriod);
  const inRange = d => !start || d >= start;

  const bills = db.bills.filter(b => inRange(b.date));
  const sales = sum(bills, billTotal);
  let collected = 0;
  db.bills.forEach(b => b.payments.forEach(p => { if (inRange(p.date)) collected += p.amount; }));
  const pending = db.bills.filter(isPending);
  const totalDue = sum(pending, billDue);

  const t = today();
  const todayBills = db.bills.filter(b => b.date === t);
  let todayCollected = 0;
  db.bills.forEach(b => b.payments.forEach(p => { if (p.date === t) todayCollected += p.amount; }));
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const dueBy = {};
  pending.forEach(b => { dueBy[b.customerId] = (dueBy[b.customerId] || 0) + billDue(b); });
  const debtors = Object.entries(dueBy).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, due]) => ({ c: cust(id) || {}, due }));

  const byCat = {};
  bills.forEach(b => b.items.forEach(i => { byCat[i.category] = (byCat[i.category] || 0) + i.qty * i.price; }));
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const max = cats[0]?.[1] || 1;
  const recent = [...db.bills].sort(byNewest).slice(0, 5);

  app.innerHTML = `
    <section class="hero">
      <small>${greet} · ${fmtDate(t)}</small>
      <div class="hero-label">Today's sales</div>
      <div class="hero-num">${money(sum(todayBills, billTotal))}</div>
      <div class="hero-sub">${todayBills.length} bill${todayBills.length === 1 ? '' : 's'} · ${money(todayCollected)} collected</div>
      <a class="btn hero-btn" href="#/new">+ New bill</a>
    </section>

    ${installPrompt ? `<div class="card install-card">
      <img src="icons/icon-192.png" alt="">
      <div><b>Install BillBook</b><small>Open it from your home screen, like any app</small></div>
      <button class="btn primary small" data-act="install">Install</button>
    </div>` : ''}

    ${isAdmin() ? profitTeaser() : ''}

    <h2>Revenue</h2>
    <div class="chips">${periods.map(([k, l]) =>
      `<button class="chip ${k === homePeriod ? 'active' : ''}" data-act="period" data-p="${k}">${l}</button>`).join('')}</div>
    <div class="stats">
      <div class="stat big"><small>Sales (billed)</small><b>${money(sales)}</b></div>
      <div class="stat paid"><small>Collected</small><b>${money(collected)}</b></div>
      <div class="stat"><small>Bills</small><b>${bills.length}</b></div>
    </div>

    ${db.bills.length ? `<div class="card">
      <h2>Monthly sales</h2>
      ${salesChart(monthlySales())}
    </div>` : ''}

    <h2>Overall</h2>
    <div class="stats">
      <a class="stat pending" href="#/bills?tab=pending"><small>Pending · ${pending.length} bill${pending.length === 1 ? '' : 's'}</small><b>${money(totalDue)}</b></a>
      <a class="stat paid" href="#/bills?tab=paid"><small>Paid bills</small><b>${db.bills.length - pending.length}</b></a>
    </div>

    ${debtors.length ? `<div class="card">
      <div class="card-head"><h2>To collect</h2><a href="#/bills?tab=pending">See all</a></div>
      <div class="list flush">${debtors.map(({ c, due }) => `<a class="row" href="#/customer/${c.id}">
        <div class="who">${avatar(c.name)}<div><strong>${esc(c.name)}</strong><small>${esc(c.phone || 'No phone')}</small></div></div>
        <div class="amt"><span class="badge pending">${money(due)}</span></div>
      </a>`).join('')}</div>
    </div>` : ''}

    ${cats.length ? `<div class="card"><h2>Sales by category</h2>
      ${cats.map(([c, v]) => `<div class="bar">
        <div class="bar-label"><span>${esc(c)}</span><b>${money(v)}</b></div>
        <div class="bar-track"><div class="bar-fill" style="width:${(v / max) * 100}%"></div></div>
      </div>`).join('')}</div>` : ''}

    <h2>Recent bills</h2>
    ${recent.length ? billList(recent) : `<div class="list"><div class="empty">No bills yet.<br><br><a class="btn primary" href="#/new">Make your first bill</a></div></div>`}
  `;
  if (animate) animateNumber($('.hero-num'), sum(todayBills, billTotal));
}

let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  if (Store.session && ['', '#', '#/'].includes(location.hash)) homeView();
});

let authInfo = { hasUsers: false };

function authView(info = authInfo) {
  authInfo = info;
  document.body.classList.add('welcome-mode');
  $('#shopName').textContent = 'BillBook';
  const demoUsers = !Store.cloud && info.hasUsers;
  app.innerHTML = info.hasUsers ? `
    <div class="welcome">
      <img src="icon.svg" class="welcome-logo" alt="">
      <h1>Sign in</h1>
      <p class="lead">Use the email and password your shop owner gave you.</p>
      <form id="loginForm" class="setup" autocomplete="on">
        <input name="email" type="email" placeholder="Email" autocomplete="username" required>
        <input name="password" type="password" placeholder="Password" autocomplete="current-password" required>
        <button class="btn primary block">Sign in</button>
      </form>
      ${demoUsers ? `<div class="demo-login">
        <small>Demo shop on this phone, password <b>demo123</b></small>
        <div class="actions">
          <button class="btn" data-demo="owner@demo.com">Open as Owner (admin)</button>
          <button class="btn" data-demo="rahul@demo.com">Open as Employee</button>
        </div></div>` : ''}
      ${Store.cloud ? '<button class="btn block" data-act="show-setup" style="margin-top:14px">First time? Set up your shop</button>' : ''}
      <p class="fine">${Store.cloud ? 'Live: your data syncs across all phones' : 'Local mode: data stays on this phone'}</p>
    </div>` : `
    <div class="welcome">
      <img src="icon.svg" class="welcome-logo" alt="">
      <h1>BillBook</h1>
      <p class="lead">Billing, stock, expenses and profit for your shop. Owner sees everything. Employees only see sales.</p>
      <ul class="features">
        <li><b>Sales for everyone</b><span>Employees bill from their own phones and never see purchases, expenses or profit.</span></li>
        <li><b>B2B ready</b><span>GST invoices, GSTIN and credit terms for business customers.</span></li>
        <li><b>Are we in profit?</b><span>Monthly report with stock cost, expenses and salaries.</span></li>
      </ul>
      <form id="setupForm" class="setup">
        <input name="shop" placeholder="Shop name" required>
        <input name="name" placeholder="Your name (owner)" required>
        <input name="email" type="email" placeholder="Your email" autocomplete="username" required>
        <input name="password" type="password" placeholder="Choose a password (6+ characters)" minlength="6" autocomplete="new-password" required>
        <button class="btn primary block">Create my shop</button>
      </form>
      ${Store.cloud ? '' : `<button class="btn block" data-act="demo">Try with demo data (owner and employees)</button>`}
      <p class="fine">${Store.cloud ? 'Live: your data syncs across all phones' : 'Local mode: data stays on this phone'}${info.hasOldData ? ' · your existing bills will be kept' : ''}</p>
    </div>`;

  const fail = err => toast(err.message || 'Something went wrong');
  const login = (email, password) => Store.signIn(email, password).then(enterApp).catch(fail);
  const lf = $('#loginForm');
  if (lf) lf.onsubmit = e => { e.preventDefault(); login(lf.email.value, lf.password.value); };
  const sf = $('#setupForm');
  if (sf) sf.onsubmit = e => {
    e.preventDefault();
    Store.setupShop({ shopName: sf.shop.value.trim(), name: sf.name.value.trim(), email: sf.email.value, password: sf.password.value })
      .then(enterApp).catch(fail);
  };
  app.onclick = async e => {
    if (e.target.closest('[data-act=show-setup]')) return authView({ ...info, hasUsers: false });
    const demo = e.target.closest('[data-demo]');
    if (demo) return login(demo.dataset.demo, 'demo123');
    if (e.target.closest('[data-act=demo]')) {
      const full = emptyDb();
      Object.assign(full, makeSampleData(1));
      full.settings.nextBillNo = full.bills.length + 1;
      await Store.setupShop({ shopName: 'Demo Fashion Store', name: 'Owner', email: 'owner@demo.com', password: 'demo123', db: full });
      await Store.seedDemoUsers('Demo Fashion Store');
      enterApp();
    }
  };
}

// A user has signed in (or the page loaded with a live session): load their view of the data.
// Another phone changed something: refresh the screen, unless someone is typing in a form.
function watchRemote() {
  Store.attach?.(db, () => {
    const a = document.activeElement;
    if (/^#\/(new|edit)/.test(location.hash) || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    renderShopName();
    route(true);
  });
  Store.onError = err => toast(err.code === 'permission-denied' ? 'Not allowed for your login' : 'Could not save: ' + (err.message || 'try again'));
}

function enterApp() {
  document.body.classList.remove('welcome-mode');
  db = Store.loadDb();
  watchRemote();
  document.body.classList.toggle('is-admin', isAdmin());
  renderShopName();
  location.hash = '#/';
  route();
}

async function signOutNow() {
  await Store.signOut();
  db = emptyDb();
  document.body.classList.remove('is-admin');
  authView({ hasUsers: true });
}

function loadSampleData() {
  const first = Math.max(db.settings.nextBillNo, ...db.bills.map(b => (b.no || 0) + 1));
  const s = makeSampleData(first);
  for (const k of ['customers', 'bills', 'products', 'purchases', 'expenses', 'staff', 'loans']) db[k].push(...s[k]);
  db.settings.nextBillNo = first + s.bills.length;
  save();
  renderShopName();
  return s;
}

function groupedBillList(bills) {
  if (!bills.length) return billList(bills);
  const groups = [];
  bills.forEach(b => {
    const g = groups[groups.length - 1];
    if (g && g.date === b.date) g.bills.push(b);
    else groups.push({ date: b.date, bills: [b] });
  });
  return groups.map(g => `<div class="day-head"><span>${dayLabel(g.date)}</span><span>${money(sum(g.bills, billTotal))}</span></div>
    ${billList(g.bills)}`).join('');
}

function billsView(tab) {
  app.innerHTML = `
    <h1>Bills</h1>
    ${tabs('#/bills?', tab)}
    <input class="search" id="q" type="search" placeholder="Search name, phone, bill no, item…">
    <div class="summary" id="summary"></div>
    <div id="list"></div>`;
  const q = $('#q');
  const draw = () => {
    const term = q.value.trim().toLowerCase();
    let list = filterTab(db.bills, tab);
    if (term) list = list.filter(b => matchBill(b, term));
    list.sort(byNewest);
    $('#summary').innerHTML = `<span>${list.length} bill${list.length === 1 ? "" : "s"}</span>` + (tab === 'pending'
      ? `<span>Total due <b>${money(sum(list, billDue))}</b></span>`
      : `<span>Total <b>${money(sum(list, billTotal))}</b></span>`);
    $('#list').innerHTML = groupedBillList(list);
  };
  q.oninput = draw;
  draw();
}

function matchBill(b, term) {
  const c = cust(b.customerId) || {};
  const hay = [c.name, c.phone, '#' + b.no, String(b.no), ...b.items.map(i => i.name + ' ' + i.category)].join(' ').toLowerCase();
  return hay.includes(term);
}

// Guess a category from the item name, e.g. "cartier watch" -> Watches.
const CATEGORY_ALIASES = {
  'Frames': ['specs', 'spectacle', 'eyeglass', 'optical'],
  'Sunglasses': ['shades', 'goggle'],
  'T-Shirts': ['tshirt', 'polo'],
  'Tracks': ['track', 'jogger'],
  'Jeans': ['jean', 'denim'],
};
function guessCategory(text) {
  const t = text.toLowerCase().replace(/[^a-z0-9]/g, '');
  let best = 'Other', bestLen = 0;
  for (const cat of db.categories) {
    const base = cat.toLowerCase().replace(/[^a-z0-9]/g, '');
    const keys = [base, base.replace(/(es|s)$/, ''), ...(CATEGORY_ALIASES[cat] || [])];
    // longest match wins, so "t-shirt" beats "shirt"
    for (const k of keys) if (k.length > bestLen && t.includes(k)) { best = cat; bestLen = k.length; }
  }
  return best;
}

function itemRow(item = {}) {
  return `<tr class="item" data-pid="${item.productId || ''}" data-img="${item.img || ''}">
    <td class="photo">
      <button type="button" class="photo-btn" data-act="photo" aria-label="Product photo">${item.img ? `<img data-img="${item.img}" alt="">` : CAMERA_ICON}</button>
      <input type="file" accept="image/*" capture="environment" data-src="camera" hidden>
      <input type="file" accept="image/*" data-src="gallery" hidden>
    </td>
    <td><input name="iname" list="itemNames" placeholder="Item name" enterkeyhint="next" value="${esc(item.name || item.category)}"><small class="cat"></small></td>
    <td><input name="qty" class="qty" type="number" min="0" step="any" inputmode="decimal" value="${item.qty > 1 ? item.qty : ''}" placeholder="1"></td>
    <td><input name="price" type="number" min="0" step="any" inputmode="decimal" enterkeyhint="next" placeholder="0" value="${item.price ?? ''}"></td>
    <td><button type="button" class="icon-btn" data-act="del-item" aria-label="Remove item">✕</button></td>
  </tr>`;
}

function billFormView(editId, presetCustomerId) {
  const bill = editId ? findBill(editId) : null;
  if (editId && !bill) return notFound();
  const c = bill ? cust(bill.customerId) : cust(presetCustomerId);

  // items sold before -> latest price, for suggestions while typing
  const known = new Map();
  [...db.bills].sort(byNewest).forEach(b => b.items.forEach(i => {
    const k = (i.name || '').toLowerCase();
    if (k && !known.has(k)) known.set(k, { name: i.name, price: i.price });
  }));
  const prodByName = name => db.products.find(p => p.name.toLowerCase() === name.trim().toLowerCase());
  const fillKnownPrice = r => {
    const name = $('[name=iname]', r).value.trim().toLowerCase();
    const price = $('[name=price]', r);
    const p = prodByName(name);
    r.dataset.pid = p ? p.id : '';
    if (p && !price.value) price.value = p.sellPrice;
    else if (!p && !price.value && known.get(name)) price.value = known.get(name).price;
  };

  app.innerHTML = `
    <h1>${bill ? 'Edit Bill #' + bill.no : 'New Bill'}</h1>
    <form id="billForm" autocomplete="off">
      <div class="card">
        <h2>Customer</h2>
        <input type="hidden" name="customerId" value="${c?.id || ''}">
        <div class="field"><label>Name</label><input name="cname" required value="${esc(c?.name)}"></div>
        <div class="field"><label>Phone</label><input name="cphone" type="tel" inputmode="tel" value="${esc(c?.phone)}"></div>
        <div class="field"><label>Customer type</label>
          <div class="seg"><label><input type="radio" name="ctype" value="retail" ${isBiz(c) ? '' : 'checked'}>Retail</label>
          <label><input type="radio" name="ctype" value="business" ${isBiz(c) ? 'checked' : ''}>Business (B2B)</label></div></div>
        <div id="bizFields" ${isBiz(c) ? '' : 'hidden'}>
          <div class="field"><label>GSTIN</label><input name="gstin" autocapitalize="characters" value="${esc(c?.gstin)}"></div>
          <div class="grid2">
            <div class="field"><label>State code</label><input name="cstate" inputmode="numeric" maxlength="2" value="${esc(c?.state)}"></div>
            <div class="field"><label>Credit days</label><input name="credit" type="number" min="0" inputmode="numeric" value="${c?.creditDays ?? ''}"></div>
          </div>
        </div>
        <div class="picked" id="picked">${c ? '✓ Existing customer' : ''}</div>
        <div class="suggest" id="suggest"></div>
      </div>

      <div class="card">
        <table class="bill-table">
          <thead><tr><th>Photo</th><th>Item</th><th>Qty</th><th>Price (₹)</th><th></th></tr></thead>
          <tbody id="items">${(bill?.items || []).map(itemRow).join('')}</tbody>
        </table>
        <button type="button" class="btn" data-act="add-item">+ Add row</button>
      </div>

      <div class="card" id="gstBox" ${isBiz(c) || bill?.gst ? '' : 'hidden'}>
        <h2>GST invoice</h2>
        <div class="field"><label>GST rate on this invoice</label>
          <select name="gstRate">${[0, 5, 12, 18, 28].map(r => `<option value="${r}" ${(bill?.gst ? bill.gst.rate : 18) === r ? 'selected' : ''}>${r === 0 ? 'No GST' : r + '%'}</option>`).join('')}</select></div>
        <small class="muted" id="gstMode"></small>
      </div>

      <div class="card">
        <div class="field"><label>Discount (₹)</label><input name="discount" type="number" min="0" step="any" inputmode="decimal" value="${bill?.discount || ''}"></div>
        ${bill ? '' : `
        <div class="grid2">
          <div class="field"><label>Paid now (₹)</label><input name="paid" type="number" min="0" step="any" inputmode="decimal" placeholder="0"></div>
          <div class="field"><label>Mode</label><select name="mode">${MODES.map(m => `<option>${m}</option>`).join('')}</select></div>
        </div>
        <button type="button" class="btn small" data-act="full-paid" aria-pressed="false">Paid in full</button>`}
        <div class="field" style="margin-top:12px"><label>Note</label><input name="note" value="${esc(bill?.note)}"></div>
        <div class="totals" id="totals"></div>
      </div>

      <button class="btn primary block">${bill ? 'Save Changes' : 'Save Bill'}</button>
      <datalist id="itemNames">${[...db.products.map(p => p.name), ...[...known.values()].map(k => k.name)].filter((n, i, a) => a.indexOf(n) === i).slice(0, 400).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    </form>`;

  const form = $('#billForm');
  const items = $('#items');
  const rows = () => $$('.item', items);
  // a photo added in this form but then removed/replaced is never saved, so drop it
  const dropUnsavedImage = img => {
    if (img && !(bill && billImageIds(bill).includes(img))) deleteImages([img]);
  };
  const isBlank = r => !$('[name=iname]', r).value.trim() && !$('[name=price]', r).value && !r.dataset.img;
  const bizNow = () => form.ctype.value === 'business';
  const gstNow = () => {
    if (!bizNow()) return undefined;
    const rate = +form.gstRate.value || 0;
    const same = !(form.cstate.value.trim() && db.settings.state) || form.cstate.value.trim() === db.settings.state;
    return { rate, mode: rate ? (same ? 'cgst-sgst' : 'igst') : 'none' };
  };
  const readItems = () => rows().filter(r => !isBlank(r)).map(r => {
    const name = $('[name=iname]', r).value.trim();
    const p = prodByName(name);
    const item = { category: p ? p.category : guessCategory(name), name, qty: parseFloat($('[name=qty]', r).value) || 1, price: parseFloat($('[name=price]', r).value) || 0 };
    if (p) item.productId = p.id;
    if (r.dataset.img) item.img = r.dataset.img;
    return item;
  });

  // "Paid in full" is a toggle: while on, the paid amount follows the total
  let fullPaid = false;
  const setFullPaid = on => {
    fullPaid = on;
    const btn = $('[data-act=full-paid]');
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on);
    btn.textContent = on ? '✓ Paid in full' : 'Paid in full';
  };

  const refreshRows = () => {
    // show at least 5 rows, and always keep an empty one at the bottom for the next item
    while (rows().length < 5) items.insertAdjacentHTML('beforeend', itemRow());
    if (!isBlank(rows().pop())) items.insertAdjacentHTML('beforeend', itemRow());
    rows().forEach(r => {
      const name = $('[name=iname]', r).value.trim();
      const qty = parseFloat($('[name=qty]', r).value) || 1;
      const p = prodByName(name);
      const cat = $('.cat', r);
      cat.classList.toggle('low', !!p && qty > p.qty);
      cat.textContent = !name ? '' : p ? `${p.category} · ${p.qty > 0 ? p.qty + ' in stock' : 'out of stock'}` : guessCategory(name);
    });
  };

  const updateTotals = () => {
    const subtotal = sum(readItems(), i => i.qty * i.price);
    const discount = parseFloat(form.discount.value) || 0;
    const draft = { items: [{ qty: 1, price: subtotal }], discount, gst: gstNow() };
    const tax = billTax(draft), total = billTotal(draft);
    $('#gstBox').hidden = !bizNow() && !bill?.gst;
    $('#gstMode').textContent = draft.gst?.rate ? (draft.gst.mode === 'igst' ? 'Other state: IGST' : 'Same state: CGST + SGST') : '';
    if (fullPaid) form.paid.value = round2(total);
    const paid = bill ? billPaid(bill) : Math.min(parseFloat(form.paid.value) || 0, total);
    $('#totals').innerHTML = `
      ${discount ? `<div class="t-row"><span>Subtotal</span><span>${money(subtotal)}</span></div>
        <div class="t-row"><span>Discount</span><span>− ${money(discount)}</span></div>` : ''}
      ${tax ? `<div class="t-row"><span>GST ${draft.gst.rate}%</span><span>${money(tax)}</span></div>` : ''}
      <div class="t-row grand"><span>Total</span><span>${money(total)}</span></div>
      <div class="t-row"><span>Paid</span><span>${money(paid)}</span></div>
      ${total - paid > 0 ? `<div class="t-row due"><span>Pending</span><span>${money(total - paid)}</span></div>` : ''}`;
  };

  // photo picked for a row: shrink it, store it, show the thumbnail
  items.onchange = async e => {
    const input = e.target;
    if (input.type !== 'file' || !input.files[0]) return;
    const r = input.closest('.item');
    const id = uid();
    try {
      await putImage(id, await compressImage(input.files[0]));
    } catch (err) {
      return toast('Could not use that photo');
    } finally {
      input.value = '';
    }
    dropUnsavedImage(r.dataset.img);
    r.dataset.img = id;
    $('.photo-btn', r).innerHTML = `<img data-img="${id}" alt="">`;
    loadImages(r);
    refreshRows();
  };

  // Enter / keyboard "Next": item -> price -> next row's item
  items.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const r = e.target.closest('.item');
    if (e.target.name === 'qty') { $('[name=price]', r).focus(); $('[name=price]', r).select(); return; }
    if (e.target.name === 'iname') {
      fillKnownPrice(r);
      updateTotals();
      $('[name=price]', r).focus();
      $('[name=price]', r).select();
    }
    else {
      refreshRows();
      $('[name=iname]', r.nextElementSibling)?.focus();
    }
  };

  // customer suggestions
  const showSuggest = () => {
    form.customerId.value = '';
    $('#picked').textContent = '';
    const n = form.cname.value.trim().toLowerCase();
    const p = normPhone(form.cphone.value);
    if (n.length < 1 && p.length < 3) { $('#suggest').innerHTML = ''; return; }
    const matches = db.customers.filter(cu =>
      (n && cu.name.toLowerCase().includes(n)) || (p.length >= 3 && normPhone(cu.phone).includes(p))).slice(0, 5);
    $('#suggest').innerHTML = matches.map(cu =>
      `<button type="button" data-act="pick-customer" data-id="${cu.id}">${esc(cu.name)} <small>${esc(cu.phone)}</small></button>`).join('');
  };
  form.cname.oninput = showSuggest;
  form.cphone.oninput = showSuggest;

  form.oninput = e => {
    if (e.target.name === 'cname' || e.target.name === 'cphone') return;
    if (e.target.name === 'paid' && fullPaid) setFullPaid(false);
    if (e.target.name === 'ctype') $('#bizFields').hidden = !bizNow();
    // picking a suggestion from the list fills in the last price
    if (e.target.name === 'iname' && (!e.inputType || e.inputType === 'insertReplacementText')) fillKnownPrice(e.target.closest('.item'));
    if (items.contains(e.target)) refreshRows();
    updateTotals();
  };
  form.onclick = e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'add-item') {
      items.insertAdjacentHTML('beforeend', itemRow());
      refreshRows();
      $('[name=iname]', rows().find(isBlank)).focus();
    } else if (act === 'photo') {
      const row = btn.closest('.item');
      const choices = [
        ['Take photo', () => $('[data-src=camera]', row).click()],
        ['Choose from gallery', () => $('[data-src=gallery]', row).click()],
      ];
      if (row.dataset.img) choices.push(['Remove photo', () => {
        dropUnsavedImage(row.dataset.img);
        row.dataset.img = '';
        btn.innerHTML = CAMERA_ICON;
        refreshRows();
      }]);
      actionSheet(choices);
      return;
    } else if (act === 'del-item') {
      const row = btn.closest('.item');
      dropUnsavedImage(row.dataset.img);
      row.remove();
      refreshRows();
    } else if (act === 'full-paid') {
      setFullPaid(!fullPaid);
      if (!fullPaid) form.paid.value = '';
    } else if (act === 'pick-customer') {
      const cu = cust(btn.dataset.id);
      form.cname.value = cu.name;
      form.cphone.value = cu.phone;
      form.customerId.value = cu.id;
      form.ctype.value = cu.type || 'retail';
      form.gstin.value = cu.gstin || '';
      form.cstate.value = cu.state || '';
      form.credit.value = cu.creditDays ?? '';
      $('#bizFields').hidden = !isBiz(cu);
      $('#picked').textContent = '✓ Existing customer';
      $('#suggest').innerHTML = '';
      $('[name=iname]', items).focus();
      return;
    }
    updateTotals();
  };

  form.onsubmit = async e => {
    e.preventDefault();
    const list = readItems();
    const noPrice = list.find(i => !i.price);
    if (noPrice) return toast(`Enter price for ${noPrice.name || 'item'}`);
    if (!list.length) return toast('Add at least one item');
    const name = form.cname.value.trim();
    if (!name) return toast('Enter customer name');
    const biz = bizNow();
    if (biz && form.gstin.value.trim() && !/^[0-9A-Z]{15}$/i.test(form.gstin.value.trim())) return toast('GSTIN should be 15 letters and digits');

    const bizFields = biz ? { type: 'business', gstin: form.gstin.value.trim().toUpperCase(), state: form.cstate.value.trim(),
      creditDays: parseInt(form.credit.value, 10) || 0 } : { type: 'retail' };
    let customerId = form.customerId.value;
    if (!customerId) {
      const phone = normPhone(form.cphone.value);
      const existing = phone && db.customers.find(cu => normPhone(cu.phone) === phone);
      if (existing) customerId = existing.id;
      else {
        customerId = uid();
        db.customers.push({ id: customerId, name, phone: form.cphone.value.trim(), createdAt: Date.now(), ...bizFields });
      }
    }
    const cu = cust(customerId);
    if (cu && (biz || cu.type === 'business')) Object.assign(cu, bizFields);

    const data = {
      customerId,
      date: bill ? bill.date : today(),
      items: list,
      discount: parseFloat(form.discount.value) || 0,
      note: form.note.value.trim(),
      docType: biz ? 'invoice' : 'bill',
    };
    const gst = gstNow();
    if (gst) data.gst = gst;
    let id;
    if (bill) {
      const kept = billImageIds(data);
      deleteImages(billImageIds(bill).filter(img => !kept.includes(img)));
      adjustStock(bill.items, -1);
      if (!gst) delete bill.gst;
      Object.assign(bill, data);
      adjustStock(list, 1);
      id = bill.id;
    } else {
      const no = await Store.nextBillNo(db);
      const nb = { id: uid(), no, createdAt: Date.now(), createdBy: Store.session.uid, createdByName: Store.session.name, payments: [], ...data };
      const paid = fullPaid ? billTotal(nb) : Math.min(parseFloat(form.paid.value) || 0, billTotal(nb));
      if (paid > 0) nb.payments.push({ id: uid(), amount: round2(paid), date: nb.date, mode: form.mode.value });
      db.bills.push(nb);
      adjustStock(list, 1);
      id = nb.id;
    }
    save();
    toast('Bill saved');
    location.hash = '#/bill/' + id;
  };

  refreshRows();
  updateTotals();
  loadImages();
}

function billView(id) {
  const b = findBill(id);
  if (!b) return notFound();
  const c = cust(b.customerId) || {};
  const s = db.settings;
  const total = billTotal(b), paid = billPaid(b), due = billDue(b);

  app.innerHTML = `
    <div class="card receipt">
      <div class="r-head">
        <strong>${esc(s.shopName)}</strong>
        <small>${esc(s.address)}${s.address && s.phone ? '<br>' : ''}${esc(s.phone)}</small>
      </div>
      <div class="r-meta">
        <div>${b.docType === 'invoice' ? 'Tax Invoice' : 'Bill'} <b>#${b.no}</b><br>${fmtDate(b.date)}${s.gstin && b.docType === 'invoice' ? `<br>GSTIN ${esc(s.gstin)}` : ''}</div>
        <div><a href="#/customer/${c.id}"><b>${esc(c.name)}</b></a><br>${esc(c.phone)}${c.gstin ? `<br>GSTIN ${esc(c.gstin)}` : ''}</div>
      </div>
      <table>
        <tr><th>Item</th><th class="n">Price</th></tr>
        ${b.items.map(i => `<tr>
          <td><div class="r-item">${i.img ? `<img class="thumb" data-img="${i.img}" data-act="view-img" alt="">` : ''}<div>${esc(i.name || i.category)}${i.qty > 1 ? ` × ${i.qty}` : ''}<small>${esc(i.category)}</small></div></div></td>
          <td class="n">${money(i.qty * i.price)}</td>
        </tr>`).join('')}
      </table>
      <div class="totals" style="margin-top:10px">
        ${b.discount || billTax(b) ? `<div class="t-row"><span>Subtotal</span><span>${money(billSubtotal(b))}</span></div>` : ''}
        ${b.discount ? `<div class="t-row"><span>Discount</span><span>− ${money(b.discount)}</span></div>` : ''}
        ${billTax(b) ? (b.gst.mode === 'igst'
          ? `<div class="t-row"><span>IGST ${b.gst.rate}%</span><span>${money(billTax(b))}</span></div>`
          : `<div class="t-row"><span>CGST ${b.gst.rate / 2}%</span><span>${money(billTax(b) / 2)}</span></div>
             <div class="t-row"><span>SGST ${b.gst.rate / 2}%</span><span>${money(billTax(b) / 2)}</span></div>`) : ''}
        <div class="t-row grand"><span>Total</span><span>${money(total)}</span></div>
        <div class="t-row"><span>Paid</span><span>${money(paid)}</span></div>
        ${due > 0 ? `<div class="t-row due"><span>Pending</span><span>${money(due)}</span></div>` : ''}
      </div>
      ${b.note ? `<p class="muted">Note: ${esc(b.note)}</p>` : ''}
      ${isBiz(c) && c.creditDays && due > 0 ? `<p class="muted">Payment due by ${fmtDate(dueDate(b))}</p>` : ''}
      ${due > 0 && s.upiId ? `<div class="upi">
        <div class="qr" id="qr"></div>
        <div><b>Scan to pay ${money(due)}</b><small>Any UPI app · ${esc(s.upiId)}</small></div>
      </div>` : ''}
      <p style="text-align:center;margin:14px 0 0">${due > 0 ? '<span class="badge pending">PENDING</span>' : '<span class="badge paid">PAID</span>'}</p>
    </div>

    ${due > 0 && !s.upiId ? `<a class="upi-hint no-print" href="#/more">＋ Add your UPI ID in More to show a scan-to-pay QR on bills</a>` : ''}

    ${due > 0 ? `
    <form class="card no-print" id="payForm">
      <h2>Receive payment</h2>
      <div class="grid2">
        <div class="field"><label>Amount (₹)</label><input name="amount" type="number" min="0" step="any" inputmode="decimal" value="${due}"></div>
        <div class="field"><label>Mode</label><select name="mode">${MODES.map(m => `<option>${m}</option>`).join('')}</select></div>
      </div>
      <button class="btn primary block">Add Payment</button>
    </form>` : ''}

    ${b.payments.length ? `<h2 class="no-print">Payments</h2>
    <div class="list no-print">${b.payments.map(p => `<div class="row">
      <div><strong>${money(p.amount)}</strong><small>${fmtDate(p.date)} · ${esc(p.mode)}</small></div>
      ${isAdmin() ? `<button class="icon-btn" data-act="del-payment" data-id="${p.id}" aria-label="Delete payment">✕</button>` : ''}
    </div>`).join('')}</div>` : ''}

    <button class="btn primary block no-print share-btn" data-act="share">Share bill</button>
    <div class="actions no-print">
      <button class="btn" data-act="whatsapp">WhatsApp</button>
      <button class="btn" data-act="print">Print</button>
      ${canEditBill(b) ? `<a class="btn" href="#/edit/${b.id}">Edit</a>` : ''}
    </div>
    ${isAdmin() ? `<p class="muted no-print" style="text-align:center">Made by ${esc(b.createdByName || 'Owner')}</p>
    <button class="btn danger block no-print" data-act="del-bill">Delete Bill</button>` : ''}`;

  if ($('#qr')) {
    loadScript(QR_LIB).then(() => {
      const qr = qrcode(0, 'M');
      qr.addData(upiLink(b, due));
      qr.make();
      $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    }).catch(() => $('.upi')?.remove());
  }
  if (navigator.canShare) loadScript(SHOT_LIB).catch(() => {}); // warm up so sharing is instant

  const payForm = $('#payForm');
  if (payForm) payForm.onsubmit = e => {
    e.preventDefault();
    const amount = Math.min(parseFloat(payForm.amount.value) || 0, billDue(b));
    if (amount <= 0) return toast('Enter an amount');
    b.payments.push({ id: uid(), amount: round2(amount), date: today(), mode: payForm.mode.value });
    save();
    toast(billDue(b) > 0 ? 'Payment added' : 'Bill fully paid ✓');
    billView(id);
  };

  app.onclick = e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'view-img' && btn.src) showImage(btn.src);
    else if (act === 'share') shareBillImage(b);
    else if (act === 'print') window.print();
    else if (act === 'whatsapp') shareWhatsApp(b);
    else if (act === 'del-payment' && confirm('Delete this payment?')) {
      b.payments = b.payments.filter(p => p.id !== btn.dataset.id);
      save();
      billView(id);
    } else if (act === 'del-bill' && confirm(`Delete bill #${b.no}? This cannot be undone.`)) {
      adjustStock(b.items, -1);
      db.bills = db.bills.filter(x => x.id !== b.id);
      deleteImages(billImageIds(b));
      save();
      toast('Bill deleted');
      location.hash = '#/bills';
    }
  };
  loadImages();
}

function shareWhatsApp(b) {
  const c = cust(b.customerId) || {};
  const due = billDue(b);
  const lines = [
    `*${db.settings.shopName}*`,
    `Bill #${b.no} · ${fmtDate(b.date)}`,
    `Customer: ${c.name}`,
    '',
    ...b.items.map(i => `${i.name || i.category}${i.qty > 1 ? ' × ' + i.qty : ''} — ${money(i.qty * i.price)}`),
    '',
    b.discount ? `Discount: −${money(b.discount)}` : '',
    `*Total: ${money(billTotal(b))}*`,
    `Paid: ${money(billPaid(b))}`,
    due > 0 ? `*Pending: ${money(due)}*` : 'Status: PAID ✅',
    '',
    'Thank you for shopping with us!',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  openWhatsApp(c.phone, lines.join('\n'));
}

function upiLink(b, amount) {
  const p = new URLSearchParams({ pa: db.settings.upiId, pn: db.settings.shopName, am: amount.toFixed(2), cu: 'INR', tn: `Bill ${b.no}` });
  return 'upi://pay?' + p.toString().replace(/\+/g, '%20').replace(/%40/g, '@');
}

// Share the receipt as a picture (photos and QR included) through Android's share sheet.
// Falls back to the text WhatsApp message where image sharing isn't supported.
async function shareBillImage(b) {
  try {
    if (!navigator.canShare) throw new Error('no share');
    await loadScript(SHOT_LIB);
    const canvas = await html2canvas($('.receipt'), { scale: 2, backgroundColor: null, logging: false });
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const file = new File([blob], `bill-${b.no}.png`, { type: 'image/png' });
    if (!navigator.canShare({ files: [file] })) throw new Error('no file share');
    await navigator.share({ files: [file], title: `Bill #${b.no}`, text: `Bill #${b.no} from ${db.settings.shopName}` });
  } catch (err) {
    if (err.name !== 'AbortError') shareWhatsApp(b);
  }
}

function openWhatsApp(rawPhone, text) {
  let phone = normPhone(rawPhone);
  if (phone.length === 10) phone = '91' + phone;
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
}

function customerStats(c) {
  const bills = db.bills.filter(b => b.customerId === c.id);
  return {
    bills,
    total: sum(bills, billTotal),
    paid: sum(bills, billPaid),
    due: sum(bills, billDue),
    last: bills.reduce((m, b) => (b.date > m ? b.date : m), ''),
  };
}

let customerFilter = 'all';
function customersView() {
  app.innerHTML = `
    <h1>Customers</h1>
    <div class="chips">${[['all', 'All'], ['retail', 'Retail'], ['business', 'Business (B2B)']].map(([k, l]) =>
      `<button class="chip ${k === customerFilter ? 'active' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <input class="search" id="q" type="search" placeholder="Search by name or phone…">
    <div class="summary" id="summary"></div>
    <div id="list"></div>`;
  const q = $('#q');
  const draw = () => {
    const term = q.value.trim().toLowerCase();
    const digits = normPhone(term);
    let list = db.customers.filter(c => customerFilter === 'all' || (c.type || 'retail') === customerFilter).map(c => ({ c, s: customerStats(c) }));
    if (term) list = list.filter(({ c }) => c.name.toLowerCase().includes(term) || (digits && normPhone(c.phone).includes(digits)));
    list.sort((a, b) => b.s.last.localeCompare(a.s.last));
    $('#summary').innerHTML = `<span>${list.length} customers</span><span>Pending <b>${money(sum(list, x => x.s.due))}</b></span>`;
    $('#list').innerHTML = list.length ? `<div class="list">${list.map(({ c, s }) => `
      <a class="row" href="#/customer/${c.id}">
        <div class="who">${avatar(c.name)}<div><strong>${esc(c.name)}</strong><small>${isBiz(c) ? 'B2B · ' : ''}${esc(c.phone || 'No phone')} · ${s.bills.length} bill${s.bills.length === 1 ? '' : 's'}</small></div></div>
        <div class="amt">${money(s.total)}<br>
          ${s.due > 0 ? `<span class="badge pending">Due ${money(s.due)}</span>` : '<span class="badge paid">Clear</span>'}
        </div>
      </a>`).join('')}</div>`
      : `<div class="list"><div class="empty">${term ? 'No customer found' : 'Customers appear here after you make a bill'}</div></div>`;
  };
  q.oninput = draw;
  app.onclick = e => {
    const chip = e.target.closest('[data-f]');
    if (chip) { customerFilter = chip.dataset.f; customersView(); }
  };
  draw();
}

function customerView(id, tab) {
  const c = cust(id);
  if (!c) return notFound();
  const s = customerStats(c);
  const bills = filterTab(s.bills, tab).sort(byNewest);
  const digits = normPhone(c.phone);

  app.innerHTML = `
    <div class="profile">${avatar(c.name)}<div><h1>${esc(c.name)}</h1><small>${isBiz(c) ? 'Business · ' : ''}${esc(c.phone || 'No phone')}${c.gstin ? ' · GSTIN ' + esc(c.gstin) : ''}${c.creditDays ? ' · ' + c.creditDays + ' days credit' : ''}</small></div></div>
    <div class="actions">
      ${digits ? `<a class="btn" href="tel:${esc(c.phone)}">Call</a>` : ''}
      ${digits && s.due > 0 ? '<button class="btn" data-act="remind">Remind</button>' : ''}
      <a class="btn primary" href="#/new?c=${c.id}">+ New Bill</a>
      <button class="btn" data-act="edit-customer">Edit</button>
    </div>
    <form class="card" id="custForm" hidden>
      <div class="field"><label>Name</label><input name="name" required value="${esc(c.name)}"></div>
      <div class="field"><label>Phone</label><input name="phone" type="tel" value="${esc(c.phone)}"></div>
      <div class="field"><label>Type</label><select name="ctype"><option value="retail" ${isBiz(c) ? '' : 'selected'}>Retail</option><option value="business" ${isBiz(c) ? 'selected' : ''}>Business (B2B)</option></select></div>
      <div id="bizEdit" ${isBiz(c) ? '' : 'hidden'}>
        <div class="field"><label>GSTIN</label><input name="gstin" autocapitalize="characters" value="${esc(c.gstin)}"></div>
        <div class="field"><label>Address</label><input name="address" value="${esc(c.address)}"></div>
        <div class="grid2">
          <div class="field"><label>State code</label><input name="cstate" maxlength="2" value="${esc(c.state)}"></div>
          <div class="field"><label>Credit days</label><input name="credit" type="number" min="0" value="${c.creditDays ?? ''}"></div>
        </div>
      </div>
      <button class="btn primary">Save</button>
      ${s.bills.length ? '' : '<button type="button" class="btn danger" data-act="del-customer">Delete customer</button>'}
    </form>
    <div class="stats">
      <div class="stat big"><small>Total purchases · ${s.bills.length} bills</small><b>${money(s.total)}</b></div>
      <div class="stat paid"><small>Paid</small><b>${money(s.paid)}</b></div>
      <div class="stat pending"><small>Pending</small><b>${money(s.due)}</b></div>
    </div>
    ${tabs(`#/customer/${c.id}?`, tab)}
    ${billList(bills, false)}`;

  const f = $('#custForm');
  f.ctype.onchange = () => { $('#bizEdit').hidden = f.ctype.value !== 'business'; };
  f.onsubmit = e => {
    e.preventDefault();
    c.name = f.elements.name.value.trim() || c.name;
    c.phone = f.phone.value.trim();
    c.type = f.ctype.value;
    if (c.type === 'business') Object.assign(c, { gstin: f.gstin.value.trim().toUpperCase(), address: f.address.value.trim(), state: f.cstate.value.trim(), creditDays: parseInt(f.credit.value, 10) || 0 });
    save();
    toast('Customer updated');
    customerView(id, tab);
  };
  app.onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'edit-customer') f.hidden = !f.hidden;
    else if (act === 'remind') {
      const lines = s.bills.filter(isPending).sort(byNewest).map(b => `• Bill #${b.no} (${fmtDate(b.date)}): ${money(billDue(b))}`);
      openWhatsApp(c.phone, [
        `Hello ${c.name},`,
        `This is a gentle reminder from *${db.settings.shopName}*.`,
        '',
        ...lines,
        '',
        `*Total pending: ${money(s.due)}*`,
        '',
        'Thank you!',
      ].join('\n'));
    }
    else if (act === 'del-customer' && confirm('Delete this customer?')) {
      db.customers = db.customers.filter(x => x.id !== id);
      save();
      location.hash = '#/customers';
    }
  };
}

function moreView() {
  const s = db.settings;
  const me = Store.session;
  const account = `
    <div class="card">
      <div class="profile">${avatar(me.name)}<div><h2 style="margin:0">${esc(me.name)}</h2><small>${isAdmin() ? 'Owner (admin): sees everything' : 'Employee: sales only'}</small></div></div>
      <button class="btn block" data-act="signout" style="margin-top:12px">Sign out</button>
    </div>`;
  if (!isAdmin()) {
    app.innerHTML = `<h1>Account</h1>${account}<a class="btn block" href="#/stock">View stock</a>`;
    app.onclick = e => { if (e.target.closest('[data-act=signout]')) signOutNow(); };
    return;
  }
  app.innerHTML = `
    <h1>Settings</h1>
    ${account}
    <div class="card" id="team">
      <h2>Team logins</h2>
      <p class="muted" style="margin-top:0">Employees can bill and see customers, but never purchases, expenses, salaries or profit.</p>
      <div class="list cat-list" id="teamList"></div>
      <form class="grid2" id="teamForm" style="margin-top:10px">
        <input name="name" placeholder="Employee name" required>
        <input name="email" type="email" placeholder="Login email" autocapitalize="off" required>
        <input name="password" type="text" placeholder="Password (6+ characters)" minlength="6" autocapitalize="off" required>
        <button class="btn primary">Add employee</button>
      </form>
    </div>
    <form class="card" id="shopForm">
      <h2>Shop details (shown on bills)</h2>
      <div class="field"><label>Shop name</label><input name="shopName" value="${esc(s.shopName)}"></div>
      <div class="field"><label>Phone</label><input name="phone" type="tel" value="${esc(s.phone)}"></div>
      <div class="field"><label>Address</label><input name="address" value="${esc(s.address)}"></div>
      <div class="field"><label>UPI ID (shows a scan-to-pay QR on pending bills)</label><input name="upi" placeholder="e.g. yourshop@okhdfcbank" autocapitalize="off" value="${esc(s.upiId)}"></div>
      <div class="grid2">
        <div class="field"><label>Shop GSTIN (for invoices)</label><input name="gstin" autocapitalize="characters" value="${esc(s.gstin)}"></div>
        <div class="field"><label>State code (e.g. 27)</label><input name="state" inputmode="numeric" maxlength="2" value="${esc(s.state)}"></div>
      </div>
      <button class="btn primary">Save</button>
    </form>

    <div class="card">
      <h2>Categories</h2>
      <div class="list cat-list">${db.categories.map((c, i) => `<div class="row">
        <span>${esc(c)}</span>
        <button class="icon-btn" data-act="del-cat" data-i="${i}" aria-label="Remove ${esc(c)}">✕</button>
      </div>`).join('')}</div>
      <form class="add-row" id="catForm">
        <input name="cat" placeholder="New category, e.g. Belts">
        <button class="btn primary">Add</button>
      </form>
    </div>

    <div class="card">
      <h2>Sample data</h2>
      ${Store.cloud && !db.customers.some(c => c.sample) ? '<p class="muted" style="margin:0">Sample data is only for local mode, so it cannot mix with your live shop.</p>' : db.customers.some(c => c.sample) ? `
        <p class="muted" style="margin-top:0">Sample customers are loaded. Remove them before you start real billing. Your own bills are kept.</p>
        <button class="btn danger block" data-act="remove-sample">Remove sample data</button>` : `
        <p class="muted" style="margin-top:0">Try the app with 100 made-up customers and a year of bills. You can remove them later with one tap.</p>
        <button class="btn block" data-act="load-sample">Load 100 sample customers</button>`}
    </div>

    <div class="card">
      <h2>Backup</h2>
      <p class="muted" style="margin-top:0">Data and product photos are saved on this device only. Download a backup regularly.</p>
      <div class="actions">
        <button class="btn" data-act="export">Download backup</button>
        <label class="btn">Restore backup<input type="file" accept="application/json,.json" id="importFile" hidden></label>
      </div>
      ${Store.cloud ? '' : '<button class="btn danger block" data-act="reset">Erase all data</button>'}
    </div>`;

  $('#shopForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    s.shopName = f.shopName.value.trim() || 'My Shop';
    s.phone = f.phone.value.trim();
    s.address = f.address.value.trim();
    s.upiId = f.upi.value.trim();
    s.gstin = f.gstin.value.trim().toUpperCase();
    s.state = f.state.value.trim();
    save();
    renderShopName();
    toast('Saved');
  };
  const drawTeam = () => Store.listUsers().then(users => {
    $('#teamList').innerHTML = users.map(u => `<div class="row">
      <span><b>${esc(u.name)}</b> <small>${esc(u.email)} · ${u.role === 'admin' ? 'Owner' : u.active ? 'Employee' : 'Switched off'}</small></span>
      ${u.role === 'admin' ? '' : `<button class="btn small" data-act="toggle-user" data-uid="${u.uid}" data-on="${u.active ? 1 : 0}">${u.active ? 'Switch off' : 'Switch on'}</button>`}
    </div>`).join('');
  });
  drawTeam();
  $('#teamForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    Store.addEmployee({ name: f.name.value.trim(), email: f.email.value, password: f.password.value })
      .then(() => { toast('Employee added'); f.reset(); drawTeam(); })
      .catch(err => toast(err.message));
  };
  $('#catForm').onsubmit = e => {
    e.preventDefault();
    const name = e.target.cat.value.trim();
    if (!name) return;
    if (db.categories.some(c => c.toLowerCase() === name.toLowerCase())) return toast('Category already exists');
    db.categories.push(name);
    save();
    moreView();
  };
  $('#importFile').onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    file.text().then(text => {
      const d = JSON.parse(text);
      if (!Array.isArray(d.bills) || !Array.isArray(d.customers)) throw new Error('bad file');
      if (!confirm(`Restore backup with ${d.bills.length} bills and ${d.customers.length} customers? Current data will be replaced.`)) return;
      const images = d.images || {};
      delete d.images;
      db = d;
      save();
      return clearImages().then(() => Promise.all(Object.entries(images).map(([id, url]) =>
        fetch(url).then(res => res.blob()).then(blob => putImage(id, blob)))));
    }).then(restored => {
      if (!restored) return;
      renderShopName();
      toast('Backup restored');
      location.hash = '#/';
    }).catch(() => toast('Not a valid backup file'));
  };
  app.onclick = e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'signout') signOutNow();
    else if (act === 'toggle-user') Store.setActive(btn.dataset.uid, btn.dataset.on !== '1').then(drawTeam);
    else if (act === 'del-cat') {
      if (db.categories.length <= 1) return toast('Keep at least one category');
      db.categories.splice(+btn.dataset.i, 1);
      save();
      moreView();
    } else if (act === 'load-sample') {
      const { customers, bills } = loadSampleData();
      toast(`Added ${customers.length} customers and ${bills.length} bills`);
      moreView();
    } else if (act === 'remove-sample' && confirm('Remove all sample customers and their bills?')) {
      db.customers = db.customers.filter(c => !c.sample);
      db.bills = db.bills.filter(b => !b.sample);
      ['products', 'purchases', 'expenses', 'staff', 'loans'].forEach(k => { db[k] = db[k].filter(x => !x.sample); });
      save();
      renderShopName();
      toast('Sample data removed');
      moreView();
    } else if (act === 'export') {
      allImages().then(async pairs => {
        const images = {};
        for (const [id, blob] of pairs) images[id] = await blobToDataURL(blob);
        const blob = new Blob([JSON.stringify({ ...db, images })], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `billbook-backup-${today()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    } else if (act === 'reset' && confirm('Erase ALL bills and customers? Download a backup first!') && confirm('Are you absolutely sure?')) {
      Store.resetData().then(() => location.reload());
      clearImages();
    }
  };
}

function notFound() {
  app.innerHTML = '<div class="empty">Not found. <a href="#/">Go home</a></div>';
}

function renderShopName() {
  $('#shopName').textContent = db.settings.shopName;
  $('#demoChip').hidden = !db.customers.some(c => c.sample);
}

// ---------- router ----------
function route(keepScroll = false) {
  const [path, qs] = location.hash.slice(1).split('?');
  const parts = (path || '/').split('/').filter(Boolean);
  const q = new URLSearchParams(qs || '');
  const tab = ['pending', 'paid', 'all'].includes(q.get('tab')) ? q.get('tab') : null;
  app.onclick = null;
  document.body.classList.remove('welcome-mode');
  if (!Store.session) return authView();
  if (!isAdmin() && parts[0] === 'money') { location.hash = '#/'; return; }

  const nav = { undefined: 'home', new: 'new', edit: 'new', bills: 'bills', bill: 'bills', customers: 'customers', customer: 'customers', money: 'money', more: 'more' }[parts[0]];
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.nav === nav));

  switch (parts[0]) {
    case undefined: homeView(true); break;
    case 'new': billFormView(null, q.get('c')); break;
    case 'edit': billFormView(parts[1]); break;
    case 'bills': billsView(tab || 'pending'); break;
    case 'bill': billView(parts[1]); break;
    case 'customers': customersView(); break;
    case 'customer': customerView(parts[1], tab || 'all'); break;
    case 'money': moneyRoute(parts.slice(1), q); break;
    case 'stock': stockView(); break;
    case 'more': moreView(); break;
    default: notFound();
  }
  if (keepScroll) return;
  window.scrollTo(0, 0);
  app.classList.remove('enter');
  void app.offsetWidth; // restart the entrance animation
  app.classList.add('enter');
}

// home period chips live outside per-view handlers
document.addEventListener('click', e => {
  const chip = e.target.closest('[data-act=period]');
  if (chip) { homePeriod = chip.dataset.p; homeView(); }
  if (e.target.closest('[data-act=install]') && installPrompt) {
    installPrompt.prompt();
    installPrompt.userChoice.finally(() => { installPrompt = null; homeView(); });
  }
});

window.addEventListener('hashchange', () => route());
Store.init().then(info => {
  authInfo = info;
  if (Store.session) { db = Store.loadDb(); watchRemote(); document.body.classList.toggle('is-admin', isAdmin()); renderShopName(); route(); }
  else authView(info);
});

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js');
}
