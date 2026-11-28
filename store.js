'use strict';

// Storage + accounts behind the app's in-memory `db`.
// This file is the LOCAL backend (demo / single phone). When firebase-config.js is filled in,
// store-firebase.js replaces `window.Store` with a cloud version that has the same methods.
//
//   Store.init()            -> Promise<{ session, hasUsers }>
//   Store.loadDb()          -> db for the signed-in role (employees get empty restricted lists)
//   Store.sync(db)          -> persist changes (called by save())
//   Store.nextBillNo(db)    -> Promise<number>
//   Store.signIn / signOut / setupShop / addEmployee / setActive / listUsers / resetData

const SALES_COLS = ['customers', 'bills', 'products'];     // employees can read these
const ADMIN_COLS = ['purchases', 'expenses', 'staff', 'loans'];     // admin only: never sent to employees
const DEFAULT_CATEGORIES = ['Watches', 'Sunglasses', 'Frames', 'T-Shirts', 'Shirts', 'Tracks', 'Jeans'];
const DEFAULT_EXPENSE_CATEGORIES = ['Rent', 'Electricity', 'Salaries', 'Business trips', 'Transport', 'Repairs',
  'Marketing', 'Internet & phone', 'Tax', 'Loan repayment', 'Other'];

function emptyDb() {
  return {
    customers: [], bills: [], products: [], purchases: [], expenses: [], staff: [], loans: [],
    categories: [...DEFAULT_CATEGORIES],
    expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
    settings: { shopName: 'My Shop', phone: '', address: '', gstin: '', nextBillNo: 1 },
  };
}

// Make an older/partial db safe to use.
function normalizeDb(d) {
  const base = emptyDb();
  const out = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
  for (const k of [...SALES_COLS, ...ADMIN_COLS, 'categories', 'expenseCategories']) if (!Array.isArray(out[k])) out[k] = base[k];
  return out;
}

const LocalStore = (() => {
  const KEY = 'billbook-v2';
  const OLD_KEY = 'billbook-v1';
  let state = null;        // { users: [], db, uid }
  let session = null;      // { uid, name, role }

  const persist = () => localStorage.setItem(KEY, JSON.stringify(state));
  const toSession = u => ({ uid: u.uid, name: u.name, role: u.role });
  const newUid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function readOld() {
    try {
      const d = JSON.parse(localStorage.getItem(OLD_KEY));
      if (d && Array.isArray(d.bills) && Array.isArray(d.customers)) return normalizeDb(d);
    } catch (e) { /* ignore */ }
    return null;
  }

  return {
    cloud: false,
    get session() { return session; },

    async init() {
      try { state = JSON.parse(localStorage.getItem(KEY)); } catch (e) { state = null; }
      if (!state || !Array.isArray(state.users)) state = { users: [], db: readOld() || emptyDb(), uid: null };
      state.db = normalizeDb(state.db);
      const u = state.users.find(x => x.uid === state.uid && x.active !== false);
      session = u ? toSession(u) : null;
      return { session, hasUsers: state.users.length > 0, hasOldData: !!readOld() && !state.users.length };
    },

    loadDb() {
      const d = JSON.parse(JSON.stringify(state.db));
      if (session?.role !== 'admin') {          // employees never receive money data
        ADMIN_COLS.forEach(c => { d[c] = []; });
        d.expenseCategories = [];
      }
      return d;
    },

    sync(db) {
      if (!session) return;
      if (session.role === 'admin') {
        state.db = normalizeDb(db);
      } else {
        // an employee can change sales data, and only the stock quantity of a product
        const full = state.db;
        full.customers = db.customers;
        full.bills = db.bills;
        full.products.forEach(p => { const q = db.products.find(x => x.id === p.id); if (q) p.qty = q.qty; });
        full.settings.nextBillNo = Math.max(full.settings.nextBillNo, db.settings.nextBillNo);
      }
      persist();
    },

    async nextBillNo(db) { return db.settings.nextBillNo++; },

    async setupShop({ shopName, name, email, password, db }) {
      const user = { uid: newUid(), name, email: email.toLowerCase(), password, role: 'admin', active: true, createdAt: Date.now() };
      state.users = [user];
      state.uid = user.uid;
      if (db) state.db = normalizeDb(db);
      state.db.settings.shopName = shopName || state.db.settings.shopName;
      state.db.settings.onboarded = true;
      session = toSession(user);
      persist();
      return session;
    },

    async signIn(email, password) {
      const u = state.users.find(x => x.email === String(email).trim().toLowerCase() && x.password === password);
      if (!u) throw new Error('Wrong email or password');
      if (u.active === false) throw new Error('This account has been switched off. Ask the owner.');
      state.uid = u.uid;
      session = toSession(u);
      persist();
      return session;
    },

    async signOut() { state.uid = null; session = null; persist(); },

    async listUsers() { return state.users.map(u => ({ uid: u.uid, name: u.name, email: u.email, role: u.role, active: u.active !== false })); },

    async addEmployee({ name, email, password }) {
      email = email.trim().toLowerCase();
      if (state.users.some(u => u.email === email)) throw new Error('That email is already used');
      if (password.length < 6) throw new Error('Password must be at least 6 characters');
      state.users.push({ uid: newUid(), name, email, password, role: 'employee', active: true, createdAt: Date.now() });
      persist();
    },

    async setActive(uid, active) {
      const u = state.users.find(x => x.uid === uid);
      if (u && u.role !== 'admin') { u.active = active; persist(); }
    },

    // demo shortcut: seed accounts for trying both roles
    async seedDemoUsers(shopName) {
      const mk = (name, email, role) => ({ uid: newUid(), name, email, password: 'demo123', role, active: true, createdAt: Date.now() });
      const admin = mk('Owner', 'owner@demo.com', 'admin');
      state.users = [admin, mk('Rahul', 'rahul@demo.com', 'employee'), mk('Sana', 'sana@demo.com', 'employee')];
      state.uid = admin.uid;
      session = toSession(admin);
      state.db.settings.shopName = shopName;
      state.db.settings.onboarded = true;
      persist();
      return session;
    },

    async resetData() { localStorage.removeItem(KEY); },
  };
})();

window.Store = LocalStore;
