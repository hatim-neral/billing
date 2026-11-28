'use strict';

// Cloud backend: Firebase Auth + Firestore (free Spark plan). Only active when firebase-config.js
// sets window.FIREBASE_CONFIG; otherwise store.js (local/demo) stays in charge.
// Security does NOT live here: it lives in firestore.rules. Employees' phones never receive the
// admin-only collections because the rules refuse the read, and this file never asks for them.

(function () {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg) return;

  const V = '10.14.1';
  const BASE = `https://www.gstatic.com/firebasejs/${V}/`;
  const SALES = SALES_COLS, ADMIN = ADMIN_COLS;

  let fb = null;                  // loaded SDK modules + handles
  let session = null;
  let unsubs = [];
  let live = null;                // db object being kept in sync (set by attach)
  let onChange = () => {};
  let onError = () => {};
  const shadow = {};              // col -> Map(id -> JSON string) of what the server has
  const store = {};               // col -> array of docs from the server (initial load)
  let metaShadow = '';

  const colsFor = role => role === 'admin' ? [...SALES, ...ADMIN] : SALES;
  const clean = obj => JSON.parse(JSON.stringify(obj));   // drops undefined, which Firestore rejects

  async function loadSdk() {
    if (fb) return fb;
    const [app, auth, fs] = await Promise.all([
      import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js'), import(BASE + 'firebase-firestore.js')]);
    const appInst = app.initializeApp(cfg);
    const db = fs.initializeFirestore(appInst, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
    fb = { app, auth, fs, appInst, db, a: auth.getAuth(appInst) };
    return fb;
  }

  const userDoc = async uid => {
    const snap = await fb.fs.getDoc(fb.fs.doc(fb.db, 'users', uid));
    return snap.exists() ? snap.data() : null;
  };

  async function openSession(user) {
    const u = await userDoc(user.uid);
    if (!u || u.active === false) {
      await fb.auth.signOut(fb.a);
      throw new Error(u ? 'This account has been switched off. Ask the owner.' : 'This login is not set up for this shop. Ask the owner to add you.');
    }
    session = { uid: user.uid, name: u.name, role: u.role };
    await startListeners();
    return session;
  }

  // Subscribe to every collection this role may read; resolves once all have delivered their first snapshot.
  function startListeners() {
    const { fs } = fb;
    stopListeners();
    const waits = [];
    colsFor(session.role).forEach(col => {
      shadow[col] = new Map();
      store[col] = [];
      waits.push(new Promise(resolve => {
        let first = true;
        unsubs.push(fs.onSnapshot(fs.collection(fb.db, col), snap => {
          store[col] = snap.docs.map(d => ({ ...d.data(), id: d.id }));
          shadow[col] = new Map(store[col].map(d => [d.id, JSON.stringify(d)]));
          if (first) { first = false; resolve(); } else applyRemote(col);
        }, err => { if (first) { first = false; resolve(); } onError(err); }));
      }));
    });
    waits.push(new Promise(resolve => {
      let first = true;
      unsubs.push(fs.onSnapshot(fs.doc(fb.db, 'meta', 'shop'), snap => {
        store.shop = snap.exists() ? snap.data() : null;
        if (first) { first = false; resolve(); } else applyRemote('shop');
      }, err => { if (first) { first = false; resolve(); } onError(err); }));
    }));
    return Promise.all(waits);
  }
  const stopListeners = () => { unsubs.forEach(u => u()); unsubs = []; };

  // Merge a server change into the live db IN PLACE, so objects the open screen holds stay valid.
  function applyRemote(col) {
    if (!live) return;
    if (col === 'shop') applyShop(live);
    else mergeInto(live[col], store[col]);
    onChange(col);
  }
  function mergeInto(arr, docs) {
    const byId = new Map(docs.map(d => [d.id, d]));
    for (let i = arr.length - 1; i >= 0; i--) if (!byId.has(arr[i].id)) arr.splice(i, 1);
    docs.forEach(d => {
      const cur = arr.find(x => x.id === d.id);
      if (!cur) arr.push(d);
      else { Object.keys(cur).forEach(k => { if (!(k in d)) delete cur[k]; }); Object.assign(cur, d); }
    });
  }
  function applyShop(d) {
    const s = store.shop;
    if (!s) return;
    const nextBillNo = d.settings.nextBillNo;
    d.settings = { ...emptyDb().settings, ...s.settings, nextBillNo, onboarded: true };
    d.categories = s.categories || d.categories;
    if (s.expenseCategories && session.role === 'admin') d.expenseCategories = s.expenseCategories;
    metaShadow = JSON.stringify(shopPayload(d));
  }
  const shopPayload = d => { const { nextBillNo, ...settings } = d.settings; return clean({ settings, categories: d.categories, expenseCategories: d.expenseCategories }); };

  const pendingErr = err => { onError(err); };

  const api = {
    cloud: true,
    get session() { return session; },
    set onError(fn) { onError = fn; },

    async init() {
      await loadSdk();
      const user = await new Promise(res => { const off = fb.auth.onAuthStateChanged(fb.a, u => { off(); res(u); }); });
      if (user) { try { await openSession(user); } catch (e) { session = null; } }
      return { session, hasUsers: true };
    },

    loadDb() {
      const d = emptyDb();
      colsFor(session.role).forEach(c => { d[c] = clean(store[c]); });
      if (session.role !== 'admin') d.expenseCategories = [];
      applyShop(d);
      d.settings.nextBillNo = 1;
      return d;
    },

    // keep this db in sync with server changes from other phones
    attach(db, cb) { live = db; onChange = cb; },

    sync(db) {
      if (!session) return;
      const { fs } = fb;
      colsFor(session.role).forEach(col => {
        const sh = shadow[col] || (shadow[col] = new Map());
        const now = new Map(db[col].map(x => [x.id, x]));
        for (const [id, item] of now) {
          const json = JSON.stringify(item);
          const old = sh.get(id);
          if (old === json) continue;
          const ref = fs.doc(fb.db, col, id);
          const prev = old ? JSON.parse(old) : null;
          // a stock change by itself is sent as +/- so two phones selling at once don't overwrite each other
          if (col === 'products' && prev && JSON.stringify({ ...prev, qty: 0 }) === JSON.stringify({ ...item, qty: 0 })) {
            fs.updateDoc(ref, { qty: fs.increment(item.qty - prev.qty) }).catch(pendingErr);
          } else {
            const data = clean(item); delete data.id;
            fs.setDoc(ref, data).catch(pendingErr);
          }
          sh.set(id, json);
        }
        for (const id of [...sh.keys()]) if (!now.has(id)) { fs.deleteDoc(fs.doc(fb.db, col, id)).catch(pendingErr); sh.delete(id); }
      });
      if (session.role === 'admin') {
        const p = JSON.stringify(shopPayload(db));
        if (p !== metaShadow) { metaShadow = p; fs.setDoc(fs.doc(fb.db, 'meta', 'shop'), JSON.parse(p)).catch(pendingErr); }
      }
    },

    async nextBillNo(db) {
      const { fs } = fb;
      const ref = fs.doc(fb.db, 'meta', 'counters');
      try {
        return await fs.runTransaction(fb.db, async tx => {
          const snap = await tx.get(ref);
          const n = snap.exists() ? snap.data().nextBillNo || 1 : 1;
          tx.set(ref, { nextBillNo: n + 1 }, { merge: true });
          return n;
        });
      } catch (e) {   // offline: use the next free number on this phone; a rare clash is better than being unable to bill
        return Math.max(0, ...db.bills.map(b => b.no || 0)) + 1;
      }
    },

    async signIn(email, password) {
      await loadSdk();
      try {
        const cred = await fb.auth.signInWithEmailAndPassword(fb.a, email.trim(), password);
        return await openSession(cred.user);
      } catch (e) {
        if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(e.code || '')) throw new Error('Wrong email or password');
        throw e;
      }
    },

    async signOut() {
      stopListeners();
      await fb.auth.signOut(fb.a);
      session = null;
      try { await fb.fs.terminate(fb.db); await fb.fs.clearIndexedDbPersistence(fb.db); } catch (e) { /* cache already clear */ }
      location.reload();   // fresh start so nothing from this user stays in memory
    },

    // First-time setup: the first account becomes the admin (rules only allow this until meta/shop exists).
    async setupShop({ shopName, name, email, password, db }) {
      await loadSdk();
      const { fs } = fb;
      let cred;
      try { cred = await fb.auth.createUserWithEmailAndPassword(fb.a, email.trim(), password); }
      catch (e) {
        if (e.code === 'auth/email-already-in-use') throw new Error('That email already has an account. Use Sign in.');
        throw e;
      }
      try {
        await fs.setDoc(fs.doc(fb.db, 'users', cred.user.uid), { name, email: email.trim().toLowerCase(), role: 'admin', active: true, createdAt: Date.now() });
      } catch (e) {
        throw new Error('A shop already exists for this Firebase project. Ask the owner for a login.');
      }
      let old = null;   // bills made on this phone before going live come along
      try { old = JSON.parse(localStorage.getItem('billbook-v1')); } catch (e) { /* none */ }
      const base = normalizeDb(db || (old && Array.isArray(old.bills) ? old : emptyDb()));
      base.settings.shopName = shopName || base.settings.shopName;
      const first = Math.max(base.settings.nextBillNo || 1, ...base.bills.map(b => (b.no || 0) + 1));
      await fs.setDoc(fs.doc(fb.db, 'meta', 'counters'), { nextBillNo: first });
      await fs.setDoc(fs.doc(fb.db, 'meta', 'shop'), shopPayload(base));
      // bring over anything that was on this phone before
      for (const col of [...SALES, ...ADMIN]) for (const item of base[col]) {
        const data = clean(item); delete data.id;
        await fs.setDoc(fs.doc(fb.db, col, item.id), data);
      }
      return await openSession(cred.user);
    },

    async listUsers() {
      const { fs } = fb;
      const snap = await fs.getDocs(fs.collection(fb.db, 'users'));
      return snap.docs.map(d => ({ uid: d.id, name: d.data().name, email: d.data().email, role: d.data().role, active: d.data().active !== false }));
    },

    // Creates the login through a second app instance so the owner stays signed in.
    async addEmployee({ name, email, password }) {
      const { fs } = fb;
      if (password.length < 6) throw new Error('Password must be at least 6 characters');
      const second = fb.app.initializeApp(cfg, 'employee-' + Date.now());
      try {
        const a2 = fb.auth.getAuth(second);
        const cred = await fb.auth.createUserWithEmailAndPassword(a2, email.trim(), password);
        await fs.setDoc(fs.doc(fb.db, 'users', cred.user.uid), { name, email: email.trim().toLowerCase(), role: 'employee', active: true, createdAt: Date.now() });
        await fb.auth.signOut(a2);
      } catch (e) {
        if (e.code === 'auth/email-already-in-use') throw new Error('That email is already used');
        throw e;
      } finally { fb.app.deleteApp(second); }
    },

    async setActive(uid, active) {
      await fb.fs.updateDoc(fb.fs.doc(fb.db, 'users', uid), { active });
    },

    // Photos live in Firestore (the free plan has no Storage). `scope: 'admin'` photos are refused to employees by the rules.
    async putPhoto(id, blob, scope = 'sales') {
      const data = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
      await fb.fs.setDoc(fb.fs.doc(fb.db, 'photos', id), { data, scope });
    },
    async getPhoto(id) {
      const snap = await fb.fs.getDoc(fb.fs.doc(fb.db, 'photos', id));
      return snap.exists() ? (await fetch(snap.data().data)).blob() : undefined;
    },
    async deletePhotos(ids) { await Promise.all(ids.map(id => fb.fs.deleteDoc(fb.fs.doc(fb.db, 'photos', id)).catch(() => {}))); },

    async resetData() { throw new Error('Erasing is only available in local mode'); },
  };

  window.Store = api;
})();
