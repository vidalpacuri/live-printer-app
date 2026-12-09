/* ---------- TikTok income report: upload the Seller Center file, get the money report ---------- */
// Seller Center → Finance → Income → Export gives an .xlsx (or .csv) whose "Order details" sheet has one
// row per settled order and per adjustment (such as withholding tax). The app reads it, keeps every order
// on this laptop (an order uploaded again replaces the old copy, so nothing is counted twice), and:
//   - RTS loss: an order that was refunded and settled below zero (the whole negative settlement)
//   - Extra shipping: the "Seller shipping fee" of the other orders
//   - Tax & adjustments: "Withholding tax" and other adjustment rows
// These replace the hand-typed temporary amounts in the dashboard's deductions. Orders the report does not
// have yet still use the RTS FEE / EXTRA SHIPPING FEE typed in the OVERALL tab. The Google Sheet is not changed.

var INCOME = { data: null, names: {}, namesFor: '', month: '' };
const INCOME_KEY = 'mymp_tiktok_income';

function incomeData() {
  if (!INCOME.data) {
    INCOME.data = load(INCOME_KEY, null) || { orders: {}, uploads: [] };
    INCOME.data.orders = INCOME.data.orders || {};
    INCOME.data.uploads = INCOME.data.uploads || [];
  }
  return INCOME.data;
}
function saveIncome() { store(INCOME_KEY, incomeData()); }

/* ---------- reading the file ---------- */

/** The files inside an .xlsx (a zip), read with the browser's own unzip. */
function openZip(buffer) {
  const dv = new DataView(buffer);
  let end = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('This is not an Excel file.');
  const count = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  const files = new Map();
  const utf8 = new TextDecoder();
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extra = dv.getUint16(p + 30, true);
    const note = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    files.set(utf8.decode(new Uint8Array(buffer, p + 46, nameLen)), { method, size, local });
    p += 46 + nameLen + extra + note;
  }
  return {
    has: (name) => files.has(name),
    async text(name) {
      const f = files.get(name);
      if (!f) return null;
      const start = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true);
      const bytes = new Uint8Array(buffer, start, f.size);
      if (f.method === 0) return utf8.decode(bytes);
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    },
  };
}

const xmlDoc = (text) => new DOMParser().parseFromString(text, 'application/xml');
const byTag = (node, tag) => [...node.getElementsByTagName(tag)];
function colIndex(ref) {
  const letters = String(ref).match(/^[A-Z]+/)?.[0] || 'A';
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

/** Every sheet of an .xlsx as rows of text: { name, rows }. */
async function readXlsx(buffer) {
  const zip = openZip(buffer);
  const shared = [];
  const ss = await zip.text('xl/sharedStrings.xml');
  if (ss) for (const si of byTag(xmlDoc(ss), 'si')) shared.push(byTag(si, 't').map((t) => t.textContent).join(''));
  const book = xmlDoc(await zip.text('xl/workbook.xml'));
  const rels = xmlDoc((await zip.text('xl/_rels/workbook.xml.rels')) || '<Relationships/>');
  const target = {};
  for (const r of byTag(rels, 'Relationship')) target[r.getAttribute('Id')] = r.getAttribute('Target');
  const sheets = [];
  for (const s of byTag(book, 'sheet')) {
    const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let path = target[rid] || '';
    path = path.startsWith('/') ? path.slice(1) : `xl/${path.replace(/^\.\//, '')}`;
    const text = await zip.text(path);
    if (!text) continue;
    const rows = [];
    for (const row of byTag(xmlDoc(text), 'row')) {
      const out = [];
      for (const c of byTag(row, 'c')) {
        const type = c.getAttribute('t');
        const v = byTag(c, 'v')[0]?.textContent ?? '';
        const value = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? byTag(c, 't').map((t) => t.textContent).join('') : v;
        out[colIndex(c.getAttribute('r'))] = value;
      }
      rows.push(Array.from(out, (x) => (x === undefined ? '' : String(x))));
    }
    sheets.push({ name: s.getAttribute('name'), rows });
  }
  return sheets;
}

function readCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return [{ name: 'csv', rows }];
}

// TikTok's fee columns (Seller shipping fee is shown on its own, as extra shipping).
const FEE_NAMES = ['TikTok Shop commission fee', 'Transaction fee', 'Shipping service fee', 'Order processing fee', 'Seller growth fee',
  'Affiliate Commission', 'Affiliate partner commission', 'Affiliate Shop Ads commission', 'TikTok Shop Partner commission', 'LIVE Specials service fee',
  'Voucher Xtra service fee', 'Flash Sale service fee', 'SFP service fee', 'Bonus cashback service fee', 'Pre-order service fee', 'Campaign resource fee',
  'EAMS Program service fee', 'TikTok PayLater program fee', 'Credit card installment service fee', 'GST'];
const money2 = (v) => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
const r2i = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** The orders and adjustments of the report's "Order details" sheet. */
function incomeRows(sheets) {
  const sheet = sheets.find((s) => /order details/i.test(s.name) && s.rows.length)
    || sheets.find((s) => s.rows.some((r) => r.includes('Order/Adjustment ID')));
  if (!sheet) throw new Error('No "Order details" in this file. Download it from Seller Center → Finance → Income → Export.');
  const h = sheet.rows.findIndex((r) => r.includes('Order/Adjustment ID'));
  const head = sheet.rows[h].map((x) => String(x).trim());
  const col = (name) => head.indexOf(name);
  const need = ['Order/Adjustment ID', 'Transaction type', 'Total settlement amount'];
  const missing = need.filter((n) => col(n) < 0);
  if (missing.length) throw new Error(`The file has no ${missing.join(', ')} column.`);
  const get = (r, name) => (col(name) >= 0 ? String(r[col(name)] ?? '').trim() : '');
  const out = [];
  for (const r of sheet.rows.slice(h + 1)) {
    const id = get(r, 'Order/Adjustment ID');
    if (!id) continue;
    const totalFees = money2(get(r, 'Total Fees'));
    const sellerShip = money2(get(r, 'Seller shipping fee'));
    out.push({
      id,
      type: get(r, 'Transaction type'),
      created: get(r, 'Order created time').slice(0, 10),
      settled: get(r, 'Order settled time').slice(0, 10),
      settle: money2(get(r, 'Total settlement amount')),
      sales: money2(get(r, 'Subtotal after seller discounts')),
      refund: money2(get(r, 'Refund subtotal after seller discounts')),
      fees: r2i(totalFees - sellerShip), // TikTok fees without the seller shipping fee (shown on its own)
      // Each TikTok fee on its own, for the fee breakdown (only the ones that are not ₱0).
      feeParts: Object.fromEntries(FEE_NAMES.map((n) => [n, money2(get(r, n))]).filter(([, x]) => x)),
      ship: sellerShip,
      returnShip: money2(get(r, 'Actual return shipping fee')),
      adj: money2(get(r, 'Adjustments')),
      reason: get(r, 'Adjustment reason').replace(/^\/$/, ''),
      related: get(r, 'Related order ID').replace(/^\/$/, ''),
    });
  }
  // The report's own period, such as "2026/11/01 - 2026/12/07".
  const rep = sheets.find((s) => /^reports$/i.test(s.name));
  const period = rep?.rows.find((r) => r.some((x) => /time period/i.test(x)))?.find((x) => /\d{4}\/\d{2}\/\d{2}/.test(x)) || '';
  return { rows: out, period };
}

/** What each row means for the income. */
function incomeKind(o) {
  if (o.type && !/^order$/i.test(o.type)) return /withholding/i.test(o.reason || o.type) ? 'tax' : 'adjustment';
  if (o.refund < 0 && o.settle < 0) return 'rts';
  if (o.refund < 0 && o.settle === 0) return 'cancelled';
  return o.ship < 0 ? 'ship' : 'order';
}
function incomeDate(text) {
  const m = String(text || '').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
const incomeLabelDate = (d) => (d ? d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');

async function uploadIncome(file) {
  const status = $('incStatus');
  status.className = 'dim tiny';
  status.textContent = `Reading ${file.name}…`;
  try {
    const sheets = /\.csv$/i.test(file.name) ? readCsv(await file.text()) : await readXlsx(await file.arrayBuffer());
    const { rows, period } = incomeRows(sheets);
    if (!rows.length) throw new Error('No orders in this file.');
    const data = incomeData();
    let added = 0, updated = 0;
    for (const o of rows) {
      const old = data.orders[o.id];
      if (!old) added++; else if (JSON.stringify(old) !== JSON.stringify(o)) updated++;
      data.orders[o.id] = o;
    }
    data.uploads.unshift({ name: file.name, at: Date.now(), period, rows: rows.length, added, updated });
    data.uploads = data.uploads.slice(0, 30);
    saveIncome();
    status.className = 'tiny okText';
    status.textContent = `${file.name}: ${plural(rows.length, 'row')} read${period ? ` (${period})` : ''} · ${added} new, ${updated} updated, ${rows.length - added - updated} already here (not counted twice).`;
    toast('TikTok report uploaded', `${added} new orders and adjustments, ${updated} updated`);
    INCOME.month = '';
    INCOME.namesFor = '';
    renderIncome();
    refreshDashWithIncome();
    syncIncomeToSheet();
  } catch (err) {
    status.className = 'tiny pinkText';
    status.textContent = `Not read: ${err.message || err}`;
  }
}

/* ---------- deductions for the dashboard ---------- */

/** RTS loss, extra shipping and tax lists for the dashboard: { has, orders, charges, shipping, tax, label }. */
function incomeLists() {
  const data = incomeData();
  const all = Object.values(data.orders);
  const item = (o, amount) => { const d = incomeDate(o.created); return { date: incomeLabelDate(d), d, order: o.related || o.id, amount: r2i(amount), fromReport: true }; };
  const charges = [], shipping = [], tax = [];
  for (const o of all) {
    const kind = incomeKind(o);
    if (kind === 'rts') charges.push(item(o, -o.settle));
    else if (kind === 'ship') shipping.push(item(o, -o.ship));
    else if (kind === 'tax' || kind === 'adjustment') tax.push({ ...item(o, -o.adj || -o.settle), reason: o.reason || o.type });
  }
  const last = data.uploads[0];
  return {
    has: all.length > 0,
    orders: new Set(all.map((o) => String(o.id))),
    charges, shipping, tax,
    label: last ? `TikTok report uploaded ${new Date(last.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${last.period ? `, ${last.period}` : ''}` : '',
  };
}

function refreshDashWithIncome() {
  if (typeof DASH !== 'undefined' && DASH.rts && typeof fillTempFees === 'function') {
    fillTempFees();
    if (typeof renderDash === 'function') renderDash();
  }
}

/* ---------- the report window ---------- */

const ymKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const incMonthKey = (o) => (incomeDate(o.created) ? ymKey(incomeDate(o.created)) : 'unknown');
function incomeMonths() {
  const keys = new Set(Object.values(incomeData().orders).map(incMonthKey));
  return [...keys].filter((k) => k !== 'unknown').sort().reverse();
}
function monthTitle(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function incomeSummary(key) {
  const list = Object.values(incomeData().orders).filter((o) => incMonthKey(o) === key);
  const of = (k) => list.filter((o) => incomeKind(o) === k);
  const orders = list.filter((o) => /^order$/i.test(o.type || 'order'));
  const sum = (l, f) => r2i(l.reduce((s, o) => s + f(o), 0));
  return {
    list, orders,
    sales: sum(orders, (o) => o.sales),
    refund: sum(orders, (o) => o.refund),
    fees: sum(orders, (o) => o.fees),
    ship: sum(of('ship'), (o) => o.ship),
    rts: sum(of('rts'), (o) => o.settle),
    tax: sum([...of('tax'), ...of('adjustment')], (o) => o.adj || o.settle),
    settle: sum(list, (o) => o.settle),
    shipAll: sum(orders, (o) => o.ship),
    feeParts: orders.reduce((acc, o) => { for (const [n, x] of Object.entries(o.feeParts || {})) acc[n] = r2i((acc[n] || 0) + x); return acc; }, {}),
    rtsList: of('rts'), shipList: of('ship'), taxList: [...of('tax'), ...of('adjustment')], cancelled: of('cancelled'),
  };
}

/** Buyer names for the order IDs, from the daily tabs of that month's sheet (read once per month). */
async function loadIncomeNames(key) {
  if (INCOME.namesFor === key) return;
  INCOME.namesFor = key;
  const idOf = (k) => { const link = typeof monthSheetLink === 'function' ? monthSheetLink(k) : String(S.monthSheets?.[k] || ''); return (link ? link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] : '') || sheetId(); };
  const id = idOf(key);
  if (!id) return;
  const [y, m] = key.split('-').map(Number);
  const two = (n) => String(n).padStart(2, '0');
  // This month's tabs and the first days of the next (orders checked out after the live).
  const days = new Date(y, m, 0).getDate();
  const mm = two(m);
  const tabs = [...Array.from({ length: days }, (_, i) => `${two(i + 1)}${mm}`), ...['01', '02', '03', '04', '05', '06', '07'].map((d) => `${d}${two(m % 12 + 1)}`)];
  const chunks = [];
  for (let i = 0; i < tabs.length; i += 19) chunks.push({ id, part: tabs.slice(i, i + 19) });
  // A buyer can mine at the end of last month and check out this month (such as Nov 30 → Dec 2), so the
  // last 10 days of last month are read too, from last month's sheet. This month's names win when both have one.
  const prev = new Date(y, m - 2, 1);
  const prevKey = `${prev.getFullYear()}-${two(prev.getMonth() + 1)}`;
  const prevDays = new Date(prev.getFullYear(), prev.getMonth() + 1, 0).getDate();
  const prevTabs = Array.from({ length: 10 }, (_, i) => `${two(prevDays - 9 + i)}${two(prev.getMonth() + 1)}`);
  const late = { id: idOf(prevKey), part: prevTabs };
  const found = {};
  const fromPrev = {};
  await Promise.all([...chunks, late].map(async ({ id, part }) => {
    const into = part === prevTabs ? fromPrev : found;
    try {
      const r = await fetch(`/api/sheet/orders?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(part.join(','))}`);
      const data = await r.json();
      for (const [order, info] of Object.entries(data.orders || {})) into[order] = info;
    } catch { /* names are optional */ }
  }));
  Object.assign(INCOME.names, fromPrev, found);
  if (!$('incomeModal').hidden) renderIncome();
}

function incomeText(key) {
  const s = incomeSummary(key);
  const p = (n) => pesoX(r2i(n));
  const who = (o) => { const b = INCOME.names[o.related || o.id]; return b ? ` @${b.username}` : ''; };
  const lines = [`TIKTOK INCOME REPORT · ${monthTitle(key)}`, '',
    `Sales (items): ${p(s.sales)}`, `Refunds: ${p(s.refund)}`, `TikTok fees: ${p(s.fees)}`,
    `Extra shipping (${s.shipList.length} orders): ${p(s.ship)}`, `RTS loss (${s.rtsList.length} orders): ${p(s.rts)}`,
    `Tax & adjustments: ${p(s.tax)}`, `TOTAL SETTLEMENT FROM TIKTOK: ${p(s.settle)}`];
  const newest = (l) => l.slice().sort((a, b) => String(b.created).localeCompare(String(a.created)));
  if (s.rtsList.length) lines.push('', 'RTS:', ...newest(s.rtsList).map((o) => `  ${o.created} ${o.id}${who(o)} ${p(o.settle)}`));
  if (s.shipList.length) lines.push('', 'Extra shipping:', ...newest(s.shipList).map((o) => `  ${o.created} ${o.id}${who(o)} ${p(o.ship)}`));
  return lines.join('\n');
}

function renderIncome() {
  const months = incomeMonths();
  if (!months.includes(INCOME.month)) INCOME.month = months[0] || '';
  const pick = $('incMonth');
  pick.replaceChildren(...months.map((k) => el('option', { value: k, text: monthTitle(k) })));
  pick.value = INCOME.month;
  $('incMonths').replaceChildren(...months.map((k) => el('button', {
    type: 'button', role: 'tab', class: k === INCOME.month ? 'active' : '', 'aria-selected': String(k === INCOME.month), text: monthTitle(k),
    onclick: () => { INCOME.month = k; renderIncome(); },
  })));
  const data = incomeData();
  const last = data.uploads[0];
  $('incUploads').textContent = last
    ? `Last upload: ${last.name}${last.period ? ` · period ${last.period}` : ''} · ${new Date(last.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${plural(Object.keys(data.orders).length, 'report row')} saved on this laptop`
    : '';
  $('incBody').hidden = !months.length;
  $('incEmpty').hidden = Boolean(months.length);
  if (!months.length) { drawIcons(); return; }
  const key = INCOME.month;
  const s = incomeSummary(key);
  const p = (n) => pesoX(r2i(n));
  const pct = (n, of) => (of ? `${(Math.abs(n) / of * 100).toFixed(1)}%` : '—');

  // Top: what TikTok paid, and three quick numbers.
  const kpi = (label, value, sub, cls = '') => el('div', { class: `incKpi ${cls}` }, el('span', { text: label }), el('b', { text: value }), sub ? el('small', { text: sub }) : null);
  $('incHero').replaceChildren(
    kpi(`TikTok paid you · ${monthTitle(key)}`, p(s.settle), `total settlement of ${plural(s.orders.length, 'order')} (${s.cancelled.length} cancelled at ₱0)`, 'main'),
    kpi('Sales (items)', p(s.sales), 'items subtotal after discounts'),
    kpi('Average per order', p(s.orders.length ? s.settle / s.orders.length : 0), 'settlement ÷ orders'),
    kpi('TikTok fees', pct(s.fees, s.sales), `of sales · ${p(s.fees)}`));

  // Where the sales went: each step from sales down to the settlement, as bars.
  const other = r2i(s.settle - (s.sales + s.refund + s.fees + s.shipAll + s.tax));
  const steps = [
    ['Sales (items)', 'what buyers paid for the items', s.sales, ''],
    ['Refunds', 'cancelled and returned items', s.refund, 'minus'],
    ['TikTok fees', 'commission, transaction and the other fees', s.fees, 'minus'],
    ['Shipping fee you paid', `Seller shipping fee: ${p(Math.abs(s.ship))} extra shipping + ${p(Math.abs(s.shipAll - s.ship))} on RTS orders`, s.shipAll, 'minus'],
    ['Tax & adjustments', 'withholding tax and other adjustments', s.tax, 'minus'],
  ];
  if (Math.abs(other) >= 0.01) steps.push(['Other', 'shipping subsidies and other amounts', other, other < 0 ? 'minus' : '']);
  const top = Math.max(1, s.sales, ...steps.map((x) => Math.abs(x[2])));
  const flow = (label, sub, amount, cls, total) => el('div', { class: `flowRow${total ? ' total' : ''}` },
    el('div', { class: 'lbl' }, label, el('small', { text: sub })),
    el('div', { class: 'flowTrack' }, el('div', { class: `flowFill ${cls}`, style: `width:${Math.max(0.5, Math.abs(amount) / top * 100)}%` })),
    el('div', { class: 'amt', text: p(amount) }));
  $('incFlow').replaceChildren(...steps.map(([l, sub, a, c]) => flow(l, sub, a, c)), flow('TikTok paid you', 'total settlement', s.settle, 'total', true));

  // TikTok fees, one bar each.
  const fees = Object.entries(s.feeParts).filter(([, v]) => Math.abs(v) >= 0.01).sort((a, b) => a[1] - b[1]);
  const feeTop = Math.max(1, ...fees.map(([, v]) => Math.abs(v)));
  $('incFeeNote').textContent = fees.length ? `${p(s.fees)} in all · ${pct(s.fees, s.sales)} of sales` : 'Upload the report again to see each fee (this copy was saved before the app read them).';
  $('incFees').replaceChildren(...fees.map(([name, v]) => el('div', { class: 'flowRow' },
    el('div', { class: 'lbl' }, name, el('small', { text: `${pct(v, s.sales)} of sales` })),
    el('div', { class: 'flowTrack' }, el('div', { class: 'flowFill minus', style: `width:${Math.abs(v) / feeTop * 100}%` })),
    el('div', { class: 'amt', text: p(v) }))));

  // Losses to watch.
  const loss = (label, value, sub, quiet) => el('div', { class: `lossCard${quiet ? ' quiet' : ''}` }, el('span', { text: label }), el('b', { text: value }), el('small', { text: sub }));
  $('incLoss').replaceChildren(
    loss('Extra shipping', p(s.ship), `${plural(s.shipList.length, 'order')} · ${pct(s.ship, s.sales)} of sales`),
    loss('RTS loss', p(s.rts), `${plural(s.rtsList.length, 'order')} returned and settled below ₱0`),
    loss('Tax & adjustments', p(s.tax), plural(s.taxList.length, 'adjustment')),
    loss('Cancelled orders', String(s.cancelled.length), `refunded at ₱0: no cost to you`, true));

  // Settlement per order day.
  const [y, m] = key.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const perDay = Array.from({ length: days }, () => ({ settle: 0, flag: 0, orders: 0 }));
  for (const o of s.list) {
    const d = incomeDate(o.created);
    if (!d) continue;
    const slot = perDay[d.getDate() - 1];
    slot.settle += o.settle;
    if (/^order$/i.test(o.type || 'order')) slot.orders++;
    const k = incomeKind(o);
    if (k === 'rts' || k === 'ship') slot.flag++;
  }
  const dayTop = Math.max(1, ...perDay.map((d) => Math.abs(d.settle)));
  $('incChart').replaceChildren(...perDay.map((d, i) => el('div', {
    class: 'day', title: `${monthTitle(key).split(' ')[0]} ${i + 1}: ${p(d.settle)} · ${plural(d.orders, 'order')}${d.flag ? ` · ${d.flag} with RTS or extra shipping` : ''}`,
  },
  d.flag ? el('span', { class: 'dot' }) : null,
  el('div', { class: `bar${d.settle < 0 ? ' neg' : ''}`, style: `height:${d.settle ? Math.max(2, Math.abs(d.settle) / dayTop * 150) : 0}px` }),
  el('span', { class: 'd', text: String(i + 1) }))));

  // Tables.
  const who = (o) => { const b = INCOME.names[o.related || o.id]; return b ? `@${b.username}${b.name && b.name !== b.username ? ` · ${b.name}` : ''}` : '—'; };
  const newest = (l) => l.slice().sort((a, b) => String(b.created).localeCompare(String(a.created)));
  const body = (id, list, cells, total) => {
    $(id).replaceChildren(...(list.length ? newest(list).map((o) => el('tr', {}, ...cells(o)))
      : [el('tr', {}, el('td', { colspan: '5', class: 'dim tiny', text: 'None this month.' }))]));
    const table = $(id).parentElement;
    table.querySelector('tfoot')?.remove();
    if (list.length && total) table.append(el('tfoot', {}, el('tr', {}, ...total)));
  };
  const td = (text, cls) => el('td', { class: cls, text });
  body('incRts', s.rtsList, (o) => [td(o.created), td(o.id, 'mono'), td(who(o)), td(p(o.settle), 'num pinkText')],
    [td('Total'), td(''), td(plural(s.rtsList.length, 'order')), td(p(s.rts), 'num pinkText')]);
  body('incTax', s.taxList, (o) => [td(o.created), td(o.reason || o.type), td(o.id, 'mono'), td(p(o.adj || o.settle), 'num pinkText')],
    [td('Total'), td(''), td(plural(s.taxList.length, 'item')), td(p(s.tax), 'num pinkText')]);
  body('incShip', s.shipList, (o) => [td(o.created), td(o.id, 'mono'), td(who(o)), td(p(o.ship), 'num pinkText'), td(p(o.settle), `num ${o.settle < 0 ? 'pinkText' : 'dim'}`)],
    [td('Total'), td(''), td(plural(s.shipList.length, 'order')), td(p(s.ship), 'num pinkText'), td('')]);
  $('incNote').textContent = 'Only orders TikTok has settled are in the report. Upload a newer report any time: orders already here are updated, never counted twice. Dates are the order dates.';
  loadIncomeNames(key);
  drawIcons();
}

function openIncome() {
  // Last in the page, so it opens on top of the dashboard it is opened from.
  if ($('incomeModal').nextElementSibling) document.body.append($('incomeModal'));
  $('incomeModal').hidden = false;
  $('incStatus').textContent = '';
  renderIncome();
}

$('incomeOpen')?.addEventListener('click', openIncome);
// Back goes to the dashboard it was opened from (the app's own close shuts every window).
$('incomeModal').querySelector('[data-close]').addEventListener('click', (e) => {
  e.stopPropagation();
  $('incomeModal').hidden = true;
});
$('incFile').addEventListener('change', async (e) => { for (const f of e.target.files) await uploadIncome(f); e.target.value = ''; });
{
  const drop = $('incDrop');
  drop.addEventListener('click', () => $('incFile').click());
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); for (const f of e.dataTransfer.files) await uploadIncome(f); });
}
$('incCopy').addEventListener('click', async () => {
  const text = incomeText(INCOME.month);
  try { await navigator.clipboard.writeText(text); } catch { /* blocked */ }
  toast('Report copied', 'Paste it in a chat or a note.');
});
let incClearArmed = false;
$('incClear').addEventListener('click', () => {
  if (!incClearArmed) {
    incClearArmed = true;
    $('incClear').lastChild.textContent = 'Click again to remove';
    setTimeout(() => { incClearArmed = false; $('incClear').lastChild.textContent = 'Remove uploaded data'; }, 4000);
    return;
  }
  incClearArmed = false;
  INCOME.data = { orders: {}, uploads: [] };
  saveIncome();
  $('incClear').lastChild.textContent = 'Remove uploaded data';
  renderIncome();
  refreshDashWithIncome();
  toast('Uploaded report removed', 'The dashboard is back to the amounts from the sheet.');
});

/* ---------- Copies for the phone dashboard ---------- */
// The phone dashboard (Google Apps Script) cannot see this laptop, so two tables are copied into the
// LIVE SELLING SALES workbook through the sheet script (Settings → Google Sheet script, version 7 or newer):
//   TIKTOK INCOME  the uploaded TikTok report's RTS loss, extra shipping and tax, again after each upload
//   DAILY HISTORY  the raw daily tabs of June 1 - Nov 3, 2026 (the app's sales history), once
//   APP SETTINGS   Settings → PF discount and All PF, for invoices made on the phone
// Only these three tabs are ever replaced. Nothing is sent when no script link is set.
const PHONE_SYNC_KEY = 'mymp_phone_sync';
function salesWorkbookId() {
  return String(S.baleCfg?.workbook || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1] || '';
}
async function syncTabToSheet(tab, header, rows) {
  if (!String(S.sheetWriteUrl || '').trim() || !salesWorkbookId()) return { ok: false, error: 'no-link' };
  try {
    const r = await fetch('/api/sheet/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: S.sheetWriteUrl, sheet: salesWorkbookId(), tab, header, rows }),
    });
    return r.status === 404 ? { ok: false, error: 'old-server' } : await r.json();
  } catch {
    return { ok: false, error: 'offline' };
  }
}
async function syncIncomeToSheet() {
  const l = incomeLists();
  if (!l.has) return;
  const row = (type, x) => [type, x.date, String(x.order || ''), String(Math.round(Math.abs(x.amount) * 100) / 100), x.reason || ''];
  const rows = [...l.charges.map((x) => row('RTS', x)), ...l.shipping.map((x) => row('SHIPPING', x)), ...l.tax.map((x) => row('TAX', x))];
  const result = await syncTabToSheet('TIKTOK INCOME', ['TYPE', 'DATE', 'ORDER ID', 'AMOUNT', 'REASON'], rows);
  const state = load(PHONE_SYNC_KEY, {}) || {};
  if (result.ok) store(PHONE_SYNC_KEY, { ...state, income: incomeData().uploads[0]?.at || Date.now(), incomeError: '' });
  else store(PHONE_SYNC_KEY, { ...state, incomeError: result.error || 'failed' });
}
async function syncHistoryToSheet() {
  try {
    const h = await (await fetch('/api/sheet/history')).json();
    const state = load(PHONE_SYNC_KEY, {}) || {};
    if (!h.tabs || !Object.keys(h.tabs).length || state.history === h.version) return;
    const rows = Object.entries(h.tabs).flatMap(([tab, list]) => list.map((r) => [...r, tab]));
    const result = await syncTabToSheet('DAILY HISTORY', [...h.header, 'SOURCE TAB'], rows);
    if (result.ok) store(PHONE_SYNC_KEY, { ...(load(PHONE_SYNC_KEY, {}) || {}), history: h.version, historyError: '' });
    else store(PHONE_SYNC_KEY, { ...(load(PHONE_SYNC_KEY, {}) || {}), historyError: result.error || 'failed' });
  } catch { /* tried again next time the app opens */ }
}
/** The PF discount settings, for invoices made on the phone (copied when they change). */
async function syncSettingsToSheet() {
  const now = JSON.stringify([String(S.pfDiscounts || ''), String(S.payDefault || '')]);
  const state = load(PHONE_SYNC_KEY, {}) || {};
  if (state.settings === now) return;
  const result = await syncTabToSheet('APP SETTINGS', ['SETTING', 'VALUE'], [['PF DISCOUNTS', String(S.pfDiscounts || '')], ['PAY DEFAULT', String(S.payDefault || '')]]);
  if (result.ok) store(PHONE_SYNC_KEY, { ...(load(PHONE_SYNC_KEY, {}) || {}), settings: now });
}
/**
 * Every daily tab of this month and last month, copied into DAILY TABS COPY every 5 minutes, so the phone reads one
 * tab instead of 30. The phone trusts the copy for 3 hours (COPIED AT) and always reads today's and yesterday's tabs live.
 */
let dailyCopyBusy = false;
async function syncDailyCopy() {
  if (dailyCopyBusy) return;
  dailyCopyBusy = true;
  try {
    const now = new Date();
    const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const months = [keyOf(now), keyOf(new Date(now.getFullYear(), now.getMonth() - 1, 1))]
      .map((key) => [key, monthSheetLink(key).match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1]])
      .filter(([, id]) => id).map(([key, id]) => `${key}:${id}`).join(',');
    if (!months) return;
    const data = await (await fetch(`/api/sheet/dailycopy?months=${encodeURIComponent(months)}`)).json();
    if (!data.ok || !data.tabs?.length) return;
    const width = Math.max(...data.tabs.flatMap((t) => t.rows.map((r) => r.length)));
    const header = ['MONTH', 'TAB', ...Array.from({ length: width }, (_, i) => `C${i + 1}`)];
    const rows = [['COPIED AT', new Date().toISOString()]];
    for (const t of data.tabs.sort((a, b) => `${a.month}${a.tab.slice(2)}${a.tab.slice(0, 2)}`.localeCompare(`${b.month}${b.tab.slice(2)}${b.tab.slice(0, 2)}`))) {
      for (const r of t.rows) rows.push([t.month, t.tab, ...r]);
    }
    const result = await syncTabToSheet('DAILY TABS COPY', header, rows);
    store(PHONE_SYNC_KEY, { ...(load(PHONE_SYNC_KEY, {}) || {}), dailyCopy: result.ok ? Date.now() : (load(PHONE_SYNC_KEY, {}) || {}).dailyCopy, dailyCopyError: result.ok ? '' : (result.error || 'failed') });
  } catch { /* tried again in 5 minutes */ } finally {
    dailyCopyBusy = false;
  }
}
setInterval(syncDailyCopy, 5 * 60e3);
setTimeout(syncDailyCopy, 45000);
// A little after the app opens: the history once, the TikTok report when a newer upload was not copied yet,
// and the PF discount settings when they changed. The settings are checked again every 10 minutes.
setInterval(syncSettingsToSheet, 10 * 60e3);
setTimeout(() => {
  syncHistoryToSheet();
  syncSettingsToSheet();
  const state = load(PHONE_SYNC_KEY, {}) || {};
  if ((incomeData().uploads[0]?.at || 0) > (state.income || 0)) syncIncomeToSheet();
}, 20000);
