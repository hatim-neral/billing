'use strict';

// Demo data: a year of a small retail + wholesale shop, with stock, purchases, expenses and staff.
// Everything created here is tagged `sample: true` so it can be removed cleanly.
// Uses a fixed random seed, so the demo looks the same every time.

const SAMPLE_FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan', 'Kabir',
  'Rohan', 'Rahul', 'Imran', 'Faizan', 'Zaid', 'Yusuf', 'Hamza', 'Karan', 'Nikhil', 'Varun',
  'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Myra', 'Sara', 'Zoya', 'Ayesha', 'Fatima', 'Priya',
  'Neha', 'Pooja', 'Riya', 'Sneha', 'Kavya', 'Meera', 'Nisha', 'Simran', 'Tanvi', 'Sana'];
const SAMPLE_LAST = ['Sharma', 'Verma', 'Patel', 'Shah', 'Khan', 'Shaikh', 'Mehta', 'Gupta', 'Singh', 'Reddy',
  'Iyer', 'Nair', 'Joshi', 'Kapoor', 'Malhotra', 'Ansari', 'Qureshi', 'Desai', 'Kulkarni', 'Bhatt'];
const SAMPLE_BIZ = ['Fashion Hub', 'Style Point', 'Trendz', 'Royal Watches', 'Optical World', 'Metro Mart', 'City Lifestyle',
  'Sunrise Traders', 'Gold Coast Retail', 'Urban Wear', 'Vision Care', 'Time Zone', 'Mega Garments', 'Lucky Stores', 'Star Boutique'];
const SAMPLE_SUPPLIERS = ['Surat Textiles', 'Titan Distributor', 'Optical Wholesale Co', 'Mumbai Watch House'];

// [category, name, sell price, cost as a share of price, supplier index]
const SAMPLE_PRODUCTS = [
  ['Watches', 'Titan Neo watch', 4999, .62, 1], ['Watches', 'Fastrack Reflex watch', 2499, .58, 1],
  ['Watches', 'Casio G-Shock watch', 8999, .70, 3], ['Watches', 'Fossil Grant watch', 11999, .66, 3],
  ['Watches', 'Timex Expedition watch', 5499, .64, 3],
  ['Sunglasses', 'Rayban Aviator sunglasses', 7499, .60, 2], ['Sunglasses', 'Fastrack wayfarer sunglasses', 1499, .55, 2],
  ['Sunglasses', 'Police sunglasses', 5499, .62, 2],
  ['Frames', 'Titan Eye+ frame', 2999, .55, 2], ['Frames', 'Vincent Chase frame', 1799, .50, 2],
  ['T-Shirts', 'Nike t-shirt', 1799, .60, 0], ['T-Shirts', 'Polo t-shirt', 999, .52, 0],
  ['Shirts', 'Peter England shirt', 1999, .58, 0], ['Shirts', 'Allen Solly shirt', 2499, .60, 0],
  ['Tracks', 'Adidas track pant', 2299, .62, 0], ['Tracks', 'Cotton track pant', 899, .55, 0],
  ['Jeans', 'Levis jeans', 3499, .66, 0], ['Jeans', 'Wrangler jeans', 2599, .62, 0],
];

function makeSampleData(startBillNo = 1) {
  // seeded random, so demo numbers are stable
  let seed = 20260;
  const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rand = (min, max) => min + Math.floor(rnd() * (max - min + 1));
  const pick = arr => arr[rand(0, arr.length - 1)];
  let seq = 0;
  const nid = p => `${p}${(++seq).toString(36)}`;
  const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return localISO(d); };
  const todayIso = localISO(new Date());
  const monthKey = (back) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - back); return localISO(d).slice(0, 7); };
  const MONTHS = 12; // full months back, plus the current one

  // ---- products
  const products = SAMPLE_PRODUCTS.map(([category, name, price, ratio, sup]) => ({
    id: nid('p'), name, category, sellPrice: price, baseCost: Math.round(price * ratio), supplier: SAMPLE_SUPPLIERS[sup],
    qty: 0, lowStockAt: category === 'Watches' ? 3 : 5, sample: true,
  }));

  // ---- customers: retail walk-ins and business buyers
  const customers = [];
  for (let i = 1; i <= 75; i++) {
    customers.push({ id: nid('c'), type: 'retail', name: `${pick(SAMPLE_FIRST)} ${pick(SAMPLE_LAST)}`,
      phone: `90000 ${String(i).padStart(5, '0')}`, createdAt: Date.now(), sample: true });
  }
  const states = ['27', '27', '27', '24', '29'];
  for (let i = 1; i <= 25; i++) {
    const state = pick(states);
    customers.push({ id: nid('c'), type: 'business', name: `${SAMPLE_BIZ[(i - 1) % SAMPLE_BIZ.length]}${i > SAMPLE_BIZ.length ? ' ' + i : ''}`,
      phone: `98000 ${String(i).padStart(5, '0')}`, gstin: `${state}ABCDE${1000 + i}F1Z${rand(1, 9)}`, state,
      address: `Shop ${rand(1, 90)}, Main Market`, creditDays: pick([15, 30, 30, 45]), createdAt: Date.now(), sample: true });
  }

  // ---- bills
  const staffNames = ['Owner', 'Rahul', 'Sana'];
  const bills = [];
  const oldest = MONTHS * 30 + 25;
  const makeBill = (cu, age) => {
    const biz = cu.type === 'business';
    const items = [];
    for (let k = biz ? rand(1, 3) : rand(1, 3); k > 0; k--) {
      const p = pick(products);
      const watch = p.category === 'Watches';
      const qty = biz ? (watch ? rand(1, 2) : rand(2, 5)) : (rnd() < 0.12 ? 2 : 1);
      const price = biz ? Math.round(p.sellPrice * 0.86) : p.sellPrice - (rnd() < 0.3 ? 100 : 0);
      if (items.some(x => x.productId === p.id)) continue;
      items.push({ productId: p.id, category: p.category, name: p.name, qty, price });
    }
    const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0);
    const discount = !biz && rnd() < 0.2 ? Math.round(subtotal * 0.05 / 10) * 10 : 0;
    const date = daysAgo(age);
    const b = { id: nid('b'), customerId: cu.id, date, items, discount, note: '', payments: [], createdAt: Date.now() + seq,
      createdByName: biz ? 'Owner' : pick(staffNames), sample: true };
    let total = subtotal - discount;
    if (biz) {
      const rate = items.every(i => ['T-Shirts', 'Shirts', 'Tracks', 'Jeans'].includes(i.category)) ? 12 : 18;
      b.docType = 'invoice';
      b.gst = { rate, mode: cu.state === '27' ? 'cgst-sgst' : 'igst' };
      total += Math.round(total * rate / 100 * 100) / 100;
    }
    const mode = () => pick(['Cash', 'UPI', 'UPI', 'Card']);
    const r = rnd();
    const addPay = (amount, d) => b.payments.push({ id: nid('y'), amount: Math.round(amount * 100) / 100, date: d, mode: biz ? pick(['UPI', 'Other']) : mode() });
    if (!biz) {
      if (r < 0.75) addPay(total, date);
      else if (r < 0.9) { const first = Math.round(total * rand(30, 70) / 100); addPay(first, date);
        if (age > 20 && rnd() < 0.5) addPay(total - first, daysAgo(age - rand(5, 20))); }
    } else if (age > (cu.creditDays || 30) + 20 ? rnd() < 0.9 : rnd() < 0.35) {
      addPay(total, daysAgo(Math.max(0, age - rand(5, cu.creditDays || 30))));
    } else if (rnd() < 0.4) addPay(total * rand(30, 60) / 100, date);
    bills.push(b);
  };
  customers.forEach(cu => {
    const biz = cu.type === 'business';
    for (let n = biz ? rand(4, 8) : rand(3, 9); n > 0; n--) {
      let age = 0;
      if (!(n === 1 && rnd() < 0.3)) do age = rand(0, oldest); while (rnd() > 1 - 0.4 * age / oldest);
      makeBill(cu, age);
    }
  });
  bills.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
  bills.forEach((b, i) => { b.no = startBillNo + i; });

  // ---- purchases: restock every month what was sold in it, plus an opening buy; costs creep up over time
  const purchases = [];
  const sold = {};   // `${productId}|${yyyy-mm}` -> qty
  bills.forEach(b => b.items.forEach(it => { const k = `${it.productId}|${b.date.slice(0, 7)}`; sold[k] = (sold[k] || 0) + it.qty; }));
  const bought = {};
  const startMonth = monthKey(MONTHS);
  SAMPLE_SUPPLIERS.forEach((sup, si) => {
    for (let back = MONTHS; back >= 0; back--) {
      const ym = monthKey(back);
      const date = `${ym}-${String(rand(2, 9)).padStart(2, '0')}`;
      if (date > todayIso) continue;
      const lines = [];
      products.filter(p => p.supplier === sup).forEach(p => {
        // buy this month's demand (a little extra in the first month); the latest month is left lean so some items run low
        let qty = (sold[`${p.id}|${ym}`] || 0) + (ym === startMonth ? rand(4, 9) : rand(0, 2));
        if (back === 0) qty = products.indexOf(p) % 5 === 0 ? 0 : qty + rand(1, 4);   // a few items are left running low
        if (!qty) return;
        const unitCost = Math.round(p.baseCost * (1 + 0.012 * (MONTHS - back) / 3));
        lines.push({ productId: p.id, name: p.name, qty, unitCost });
        bought[p.id] = (bought[p.id] || 0) + qty;
      });
      if (!lines.length) continue;
      const amount = lines.reduce((s, l) => s + l.qty * l.unitCost, 0);
      const stillOwing = back <= 1 && rnd() < 0.6;
      purchases.push({ id: nid('u'), date, supplier: sup, lines, amount, paid: stillOwing ? Math.round(amount * 0.4) : amount,
        note: '', createdAt: Date.now() + seq, sample: true });
    }
  });
  products.forEach(p => {
    const soldTotal = bills.reduce((s, b) => s + b.items.filter(i => i.productId === p.id).reduce((q, i) => q + i.qty, 0), 0);
    p.qty = Math.max(0, (bought[p.id] || 0) - soldTotal);
    delete p.baseCost;
  });

  // ---- staff and expenses
  const staff = [
    { id: nid('s'), name: 'Imran Khan', role: 'Salesman', monthlySalary: 15000, joinDate: monthKey(MONTHS) + '-01', active: true, sample: true },
    { id: nid('s'), name: 'Sana Shaikh', role: 'Cashier', monthlySalary: 12000, joinDate: monthKey(MONTHS) + '-01', active: true, sample: true },
    { id: nid('s'), name: 'Ramesh', role: 'Helper', monthlySalary: 8000, joinDate: monthKey(MONTHS) + '-01', active: true, sample: true },
  ];
  const expenses = [];
  const addExp = (date, category, amount, note, extra = {}) => {
    if (date > todayIso) return;
    expenses.push({ id: nid('e'), date, category, amount, note, mode: pick(['Cash', 'UPI', 'Other']), createdAt: Date.now() + seq, sample: true, ...extra });
  };
  for (let back = MONTHS; back >= 0; back--) {
    const ym = monthKey(back);
    addExp(`${ym}-01`, 'Rent', 22000, 'Shop rent', { paidTo: 'Landlord' });
    addExp(`${ym}-10`, 'Electricity', rand(3800, 6200), 'Light bill', { paidTo: 'MSEDCL' });
    addExp(`${ym}-12`, 'Internet & phone', 1499, 'Broadband + mobile');
    addExp(`${ym}-15`, 'Transport', rand(2200, 4500), 'Delivery and courier');
    if (rnd() < 0.5) addExp(`${ym}-20`, 'Marketing', rand(2000, 6000), 'Instagram ads and flyers');
    if (rnd() < 0.3) addExp(`${ym}-22`, 'Repairs', rand(1500, 5000), 'AC and display lights');
    // salaries for the previous month are paid on the 1st; an advance now and then
    if (back < MONTHS) {
      const prev = monthKey(back + 1);
      staff.forEach(st => {
        addExp(`${ym}-01`, 'Salaries', st.monthlySalary, `${st.name}, salary for ${prev}`, { staffId: st.id, kind: 'salary', paidTo: st.name });
        if (st.name === 'Ramesh' && rnd() < 0.3) addExp(`${ym}-18`, 'Salaries', 2000, `${st.name}, advance`, { staffId: st.id, kind: 'advance', paidTo: st.name });
      });
    }
  }
  addExp(`${monthKey(8)}-14`, 'Business trips', 14500, 'Surat trip: buying stock, travel and stay', { paidTo: 'Travel' });
  addExp(`${monthKey(5)}-09`, 'Business trips', 9800, 'Mumbai wholesale market visit');
  addExp(`${monthKey(3)}-17`, 'Repairs', 130000, 'Shop renovation (new racks and lights)', { paidTo: 'Contractor' });
  addExp(`${monthKey(10)}-25`, 'Tax', 62000, 'Advance tax and GST dues', { paidTo: 'Govt' });
  addExp(`${monthKey(1)}-24`, 'Business trips', 12500, 'Delhi trade fair');
  addExp(`${monthKey(0)}-03`, 'Marketing', 4000, 'Diwali offer posters');

  expenses.sort((a, b) => a.date.localeCompare(b.date));
  // ---- loans: repayments are recorded as expenses (category Loan repayment) linked by loanId
  const loans = [
    { id: nid('l'), lender: 'HDFC Bank', amount: 500000, totalPayable: 597860, emi: 16607, emiDay: 5, date: `${monthKey(8)}-05`, note: 'Business expansion loan, 36 months', sample: true },
    { id: nid('l'), lender: 'Brother (personal)', amount: 50000, totalPayable: 50000, emi: 5000, emiDay: 10, date: `${monthKey(4)}-10`, note: 'Family loan, paying back 5,000 a month', sample: true },
  ];
  for (let back = 7; back >= 0; back--) addExp(`${monthKey(back)}-05`, 'Loan repayment', 16607, 'HDFC Bank EMI', { loanId: loans[0].id, paidTo: 'HDFC Bank', mode: 'Other' });
  for (let back = 3; back >= 0; back--) addExp(`${monthKey(back)}-10`, 'Loan repayment', 5000, 'Brother, loan repayment', { loanId: loans[1].id, paidTo: 'Brother', mode: 'UPI' });
  expenses.sort((a, b) => a.date.localeCompare(b.date));
  return { customers, bills, products, purchases, expenses, staff, loans };
}
