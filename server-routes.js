// Made by phone/build.mjs from server.js: do not edit here.
window.PHONE_SERVER = function phoneServer({ app, express, PORT, HOST, fetch, HISTORY_ID, historyBook, historyTab, historyTabNames, historyMonth }) {
/* ---------- JJ and RTS names from the Google Sheet ---------- */

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** The tab holds side-by-side tables, each starting with a "#" column. */
function findTables(header) {
  const tables = [];
  header.forEach((name, column) => {
    const label = name.trim().toUpperCase();
    if (label === '#') tables.push({ columns: {}, start: column });
    else if (tables.length && label) {
      const table = tables.at(-1);
      if (!(label in table.columns)) table.columns[label] = column;
    }
  });
  return tables.filter((t) => 'USERNAME' in t.columns);
}

function collectNames(rows, table) {
  const people = new Map();
  for (const row of rows) {
    const username = (row[table.columns.USERNAME] ?? '').trim().replace(/^@+/, '');
    if (!username || username.startsWith('#')) continue;
    const key = username.toLowerCase();
    const person = people.get(key) ?? { username, name: '', count: 0, amount: 0, date: '' };
    person.count += 1;
    person.name = (row[table.columns.NAME] ?? '').trim() || person.name;
    person.date = (row[table.columns.DATE] ?? '').trim() || person.date;
    person.amount += Number(row[table.columns.AMOUNT]) || 0;
    people.set(key, person);
  }
  return [...people.values()];
}

/** Order ID to username, read from the tabs that hold sales rows. Later tabs win over earlier ones. */
app.get('/api/sheet/orders', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  const tabs = String(req.query.tabs ?? '').split(',').filter((t) => /^[\w -]{1,30}$/.test(t)).slice(0, 20);
  // June – October 2026 (and Nov 1-3) are kept in the app's sales history, not in a sheet: read those tabs from
  // there, so buyer names of older orders (such as RTS from October) are found again.
  const inHistory = (() => { try { return new Set(historyTabNames()); } catch { return new Set(); } })();
  const fromHistory = id === HISTORY_ID ? [] : tabs.filter((tab) => inHistory.has(tab));
  const historyResults = (id === HISTORY_ID ? tabs : fromHistory).map((tab) => {
    try { const rows = historyTab(tab); return rows?.length ? { tab, rows } : null; } catch { return null; }
  });
  const sheetTabs = id === HISTORY_ID ? [] : tabs;
  const results = [...historyResults, ...await Promise.all(sheetTabs.map(async (tab) => {
    try {
      const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok || !(response.headers.get('content-type') ?? '').includes('csv')) return null;
      return { tab, rows: parseCsv(await response.text()) };
    } catch {
      return null;
    }
  }))];
  const orders = {};
  const tabsRead = [];
  for (const result of results) {
    if (!result) continue;
    // A missing tab can come back as a different tab, so only a sales layout counts.
    const header = (result.rows[0] ?? []).map((name) => name.trim().toUpperCase());
    const orderColumn = header.indexOf('ORDER ID');
    const userColumn = header.indexOf('USERNAME');
    const nameColumn = header.indexOf('SOLD TO');
    if (orderColumn < 0 || userColumn < 0) continue;
    tabsRead.push(result.tab);
    for (const row of result.rows.slice(1)) {
      const orderId = (row[orderColumn] ?? '').trim();
      const username = (row[userColumn] ?? '').trim().replace(/^@+/, '');
      if (!/^\d{15,20}$/.test(orderId) || !username) continue;
      // One checkout can cover buyers who mined under different usernames, so keep every one.
      const name = (row[nameColumn] ?? '').trim();
      const order = orders[orderId] ?? (orders[orderId] = { username, name, tab: result.tab, users: [] });
      if (!order.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) order.users.push({ username, name });
    }
  }
  if (!tabsRead.length) return res.status(502).json({ error: 'Could not read the sales tabs. Check the sheet link and that anyone with the link can view it.' });
  res.json({ orders, tabsRead });
});

/** Rows per username in one daily tab, so the app knows how many times a buyer was already pinned today. */
/** Unpaid items for the invoice: rows in the daily tabs whose PAID and ORDER ID are still empty. */
app.get('/api/sheet/unpaid', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  const tabs = [...new Set(String(req.query.tabs ?? '').split(',').filter((t) => /^\d{4}$/.test(t)))].slice(0, 31);
  const results = await Promise.all(tabs.map(async (tab) => {
    try { return { tab, rows: await readTab(id, tab) }; } catch { return null; }
  }));
  const rows = [];
  const dp = [];
  const tabsRead = [];
  const seen = new Set();
  for (const result of results) {
    if (!result?.rows?.length) continue;
    const header = result.rows[0].map((name) => name.trim().toUpperCase());
    const col = (name) => header.indexOf(name);
    const [dateC, nameC, userC, orderC, itemsC, amountC, paidC, dedC] = ['DATE', 'SOLD TO', 'USERNAME', 'ORDER ID', 'TOTAL ITEM/S', 'AMOUNT', 'PAID', 'DEDUCTION'].map(col);
    if (userC < 0 || orderC < 0 || amountC < 0 || paidC < 0) continue;
    const dpC = dpColumn(header);
    // A missing tab comes back as another tab: skip it when its dates are a different day, or it repeats a tab already read.
    const body = result.rows.slice(1).filter((r) => (r[userC] ?? '').trim());
    const firstDate = dateC >= 0 ? body.map((r) => (r[dateC] ?? '').trim()).find(Boolean) : '';
    // A tab with no buyer rows yet (or no dates) has no first date: that must not stop the app.
    const day = firstDate?.match(/\b(\d{1,2})\b/)?.[1];
    if (day && Number(day) !== Number(result.tab.slice(0, 2))) continue;
    const signature = JSON.stringify(body.slice(0, 5));
    if (seen.has(signature)) continue;
    seen.add(signature);
    tabsRead.push(result.tab);
    for (const r of body) {
      const amount = Number(String(r[amountC] ?? '').replace(/[^\d.]/g, '')) || 0;
      // DP column: downpayment already paid on this row's item.
      const rowDp = dpC >= 0 ? Number(String(r[dpC] ?? '').replace(/[^\d.]/g, '')) || 0 : 0;
      if (rowDp > 0) dp.push({ tab: result.tab, date: dateC >= 0 ? (r[dateC] ?? '').trim() : '', username: (r[userC] ?? '').trim().replace(/^@+/, ''), amount: rowDp });
      // Downpayment rows: ORDER ID says DP (or DOWN...), already paid. Taken off the invoice total.
      // (Only when the tab has no DP column; with one, the column is the downpayment.)
      if (dpC < 0 && /\bDP\b|DOWN\s*PAY/i.test(r[orderC] ?? '') && amount > 0) {
        dp.push({ tab: result.tab, date: dateC >= 0 ? (r[dateC] ?? '').trim() : '', username: (r[userC] ?? '').trim().replace(/^@+/, ''), amount });
        continue;
      }
      // Not checked out yet: ORDER ID empty, or PF (a reservation) with PAID still empty.
      if ((r[paidC] ?? '').trim() || ((r[orderC] ?? '').trim() && !/^(PF|PERSONAL)$/i.test((r[orderC] ?? '').trim()))) continue;
      // A PERSONAL row marked JJ, CANCELLED, RTS or FREE in MOP is not billed.
      if (/^PERSONAL$/i.test((r[orderC] ?? '').trim()) && /\b(JJ|CANCELL?ED|RTS|FREE)\b/i.test(r[col('MOP')] ?? '')) continue;
      if (amount <= 0) continue;
      const items = Math.max(1, Number(r[itemsC]) || 1);
      // A PF row keeps the regular price in AMOUNT and the PF discount in DEDUCTION.
      const deduction = dedC >= 0 ? Number(String(r[dedC] ?? '').replace(/[^\d.]/g, '')) || 0 : 0;
      rows.push({
        tab: result.tab,
        date: dateC >= 0 ? (r[dateC] ?? '').trim() : '',
        name: nameC >= 0 ? (r[nameC] ?? '').trim() : '',
        username: (r[userC] ?? '').trim().replace(/^@+/, ''),
        items,
        dp: rowDp,
        price: Math.round((Math.max(0, amount - deduction) / items) * 100) / 100,
      });
    }
  }
  if (!tabsRead.length) return res.status(502).json({ error: 'Could not read the daily tabs. Check the sheet link and that anyone with the link can view it.' });
  res.json({ rows, dp, tabsRead });
});

/** Month view of the Live Dashboard: every row of the Summary tab (all days of the sheet's month). */
app.get('/api/sheet/month', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  // The month's daily tabs (01MM … today), the source of truth the seller keeps up to date.
  // Without tabs (an older app page), the Summary tab is read as before.
  const tabs = [...new Set(String(req.query.tabs ?? '').split(',').filter((t) => /^\d{4}$/.test(t)))].slice(0, 31);
  // Days of this month that are only in the sales history (such as Nov 1-3), read from there.
  const month = String(req.query.month ?? '');
  const fromHistory = id !== HISTORY_ID && /^\d{4}-\d{2}$/.test(month)
    ? historyTabNames().filter((t) => historyMonth(t) === month && !tabs.includes(t)) : [];
  if (tabs.length || fromHistory.length) {
    const results = await Promise.all([...tabs.map((tab) => [id, tab]), ...fromHistory.map((tab) => [HISTORY_ID, tab])].map(async ([book, tab]) => {
      try { return { tab, data: dailyTabRows(await readDailyTab(book, tab), tab) }; } catch { return { tab, data: null, failed: true }; }
    }));
    const read = results.filter((r) => r.data);
    const failed = results.filter((r) => r.failed).map((r) => r.tab);
    const rows = read.flatMap((r) => r.data.rows.map((row) => ({ ...row, date: row.date || r.tab, tab: r.tab })));
    // Only the daily tabs count (the seller edits in one place). The Summary tab is no longer read here: in a file
    // without one, Google answers with the first tab instead (such as "Daily Sales Dashboard"), and its rows
    // were added as extra days or counted twice.
    const summary = null;
    const covered = new Set(rows.map((r) => r.date));
    const extra = (summary?.rows ?? []).filter((r) => !covered.has(r.date));
    if (!read.length && !extra.length) return res.json({ found: false, rows: [], failed, error: 'Could not read the daily tabs of this month. Check the sheet link and that anyone with the link can view it.' });
    const dayOf = (r) => Number(String(r.date).match(/\b(\d{1,2})\b/)?.[1]) || 0;
    return res.json({
      found: true,
      rows: [...extra, ...rows].sort((a, b) => dayOf(a) - dayOf(b)),
      hasCapital: read.some((r) => r.data.hasCapital) || Boolean(extra.length && summary?.hasCapital),
      tabsRead: read.map((r) => r.tab),
      summaryDays: [...new Set(extra.map((r) => r.date))],
      failed,
    });
  }
  // A month with no daily tabs yet has no sales (the Summary tab is not read for it either).
  if ('tabs' in req.query) return res.json({ found: false, rows: [], failed: [], error: 'No daily tabs for this month yet.' });
  try {
    const summary = summaryRows(await readTab(id, 'Summary'));
    if (!summary) return res.json({ found: false, rows: [], error: 'No Summary tab with DATE, USERNAME and AMOUNT columns in this sheet.' });
    res.json({ found: true, rows: summary.rows, hasCapital: summary.hasCapital });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/** Bales window: the BALE SETTINGS and OVERALL tabs of the LIVE SELLING SALES workbook. */
app.get('/api/sheet/bales', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    // Paid sales come from the daily tabs of every month (and the sales history), not from OVERALL.
    const [settings, daily] = await Promise.all([readTab(id, 'BALE SETTINGS'), allDailySales(req.query.months)]);
    const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
    // The header row holding all the needed names (a missing tab comes back as another tab, so it is not found).
    const table = (all, need) => {
      if (!all?.length) return null;
      const h = all.slice(0, 6).findIndex((r) => need.every((n) => r.map((x) => x.trim().toUpperCase()).includes(n)));
      if (h < 0) return null;
      const head = all[h].map((x) => x.trim().toUpperCase());
      return { cell: (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : ''), rows: all.slice(h + 1) };
    };
    const s = table(settings, ['BALE CODE', 'TOTAL PCS']);
    if (!s && !daily.rows.length) return res.status(502).json({ error: 'Could not read BALE SETTINGS or the daily tabs. Check the sheet links and that anyone with the link can view them.' });
    const bales = s ? s.rows.map((r) => ({
      code: s.cell(r, 'BALE CODE'), pcs: num(s.cell(r, 'TOTAL PCS')), cost: num(s.cell(r, 'BALE COST')),
      cap: num(s.cell(r, 'CAPITAL PER PC')), status: s.cell(r, 'STATUS').toUpperCase(),
    })).filter((b) => b.code) : [];
    const sales = daily.rows.filter((r) => r.bale).map((r) => ({
      date: r.date || r.tab, code: r.bale, qty: r.items, amount: r.amount, deduction: r.deduction, paid: r.paid,
      buyer: r.name, user: r.username, order: r.order, mop: r.mop, source: r.source, fromDaily: true,
    }));
    res.json({ bales, sales, fromDaily: { rows: sales.length, days: daily.days, months: daily.months, failed: daily.failed.length }, hasSettings: Boolean(s), hasOverall: true });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "December 5", "Dec 5, 2026" or "12/5/2026" as a month-day key, or '' when it is not a date. */
function monthDayKey(text) {
  const t = String(text ?? '').trim().toLowerCase().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/, '');
  let m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\b/); // "5 December 2026"
  if (m) {
    const i = MONTHS.findIndex((name) => name.startsWith(m[2].slice(0, 3)));
    if (i >= 0) return `${i + 1}-${Number(m[1])}`;
  }
  m = t.match(/^([a-z]{3,9})\.?\s+(\d{1,2})\b/);
  if (m) {
    const i = MONTHS.findIndex((name) => name.startsWith(m[1].slice(0, 3)));
    if (i >= 0) return `${i + 1}-${Number(m[2])}`;
  }
  m = t.match(/^(\d{1,2})\/(\d{1,2})\//);
  if (m) return `${Number(m[1])}-${Number(m[2])}`;
  m = t.match(/^\d{4}-(\d{1,2})-(\d{1,2})/);
  return m ? `${Number(m[1])}-${Number(m[2])}` : '';
}

/** A daily tab read again only after a while: 1 minute for the last 10 days, 15 minutes for older days. */
async function readDailyTab(id, tab) {
  if (id === HISTORY_ID) return historyTab(tab);
  const key = `${id}|${tab}`;
  const hit = TAB_CACHE.get(key);
  const day = Number(tab.slice(0, 2)), month = Number(tab.slice(2));
  const now = new Date();
  const d = new Date(now.getFullYear(), month - 1, day);
  if (d > now) d.setFullYear(d.getFullYear() - 1);
  const ttl = now - d > 10 * 864e5 ? 15 * 60e3 : 60e3;
  if (hit && Date.now() - hit.at < ttl) return hit.rows;
  const rows = await readTab(id, tab);
  if (rows) TAB_CACHE.set(key, { at: Date.now(), rows });
  return rows;
}

/** The daily-tab names (DDMM) a sheet really has, or [] when its tab list cannot be read. */
async function dailyTabNames(id) {
  if (id === HISTORY_ID) return historyTabNames();
  try {
    const html = await (await fetch(`https://docs.google.com/spreadsheets/d/${id}/htmlview`, { signal: AbortSignal.timeout(15000) })).text();
    return [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)",/g)].map(([, name]) => unescapeJs(name).trim()).filter((n) => /^\d{4}$/.test(n));
  } catch {
    return [];
  }
}

/**
 * Every sales row, from the daily tabs only: each month's own sheet ("2026-12:ID,2026-11:ID"), reading only that
 * month's tabs (a sheet can hold copies of another month's tabs), plus the sales history for the days no sheet has.
 */
async function allDailySales(monthsParam) {
  const months = new Map();
  for (const part of String(monthsParam || '').split(',')) {
    const [key, id] = part.split(':').map((x) => x.trim());
    if (/^\d{4}-\d{2}$/.test(key) && /^[a-zA-Z0-9_-]{20,100}$/.test(id || '')) months.set(key, id);
  }
  const jobs = [];
  const taken = new Set();
  for (const [key, id] of [...months].slice(0, 24)) {
    if (id === HISTORY_ID) continue;
    let names = await dailyTabNames(id);
    if (!names.length) {
      // Tab list not readable: every day of the month by name.
      const [y, m] = key.split('-').map(Number);
      names = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${String(i + 1).padStart(2, '0')}${key.slice(5)}`);
    }
    for (const tab of names.filter((t) => t.slice(2) === key.slice(5))) {
      jobs.push({ id, tab, key });
      taken.add(`${key}|${tab}`);
    }
  }
  for (const tab of historyTabNames()) {
    if (!taken.has(`${historyMonth(tab)}|${tab}`)) jobs.push({ id: HISTORY_ID, tab, key: historyMonth(tab) });
  }
  const rows = [];
  const failed = [];
  const days = new Set();
  let next = 0;
  // A few tabs at a time: Google refuses a burst of requests.
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      let data = null;
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          const all = await readDailyTab(job.id, job.tab);
          ok = Boolean(all);
          data = all ? dailyTabRows(all, job.tab) : null;
        } catch { ok = false; }
        if (!ok && job.id !== HISTORY_ID) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
      if (!ok) { failed.push(job.tab); continue; }
      const list = data?.rows ?? [];
      if (list.length) days.add(job.tab);
      for (const r of list) rows.push({ ...r, tab: job.tab, month: job.key, history: job.id === HISTORY_ID });
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { rows, failed, days: days.size, months: [...new Set(jobs.map((j) => j.key))].sort() };
}

/** Rows (same shape as OVERALL's) of the daily tabs for the days OVERALL has no rows for. */
async function dailySalesMissingFromOverall(dailyParam, overallSales) {
  const ids = [...new Set(dailyParam.split(',').map((x) => x.trim()).filter((x) => /^[a-zA-Z0-9_-]{20,100}$/.test(x)))].slice(0, 4);
  if (!ids.length) return { sales: [], days: [], failed: 0 };
  const inOverall = new Set(overallSales.map((r) => monthDayKey(r.date)).filter(Boolean));
  // OVERALL rows whose date cannot be read are matched row by row against the daily rows instead.
  const sig = (r) => [String(r.user || '').toLowerCase().replace(/^@+/, ''), String(r.code || '').toLowerCase(), r.qty, r.amount, String(r.order || '').replace(/\s/g, '')].join('|');
  const undated = new Map();
  for (const r of overallSales) if (!monthDayKey(r.date)) undated.set(sig(r), (undated.get(sig(r)) || 0) + 1);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  // Only the days after the newest day OVERALL has (and a short stretch before it, for gaps) are needed.
  const newest = overallSales.map((r) => r.date).filter((d) => monthDayKey(d)).slice(-1)[0];
  let from = new Date(now.getTime() - 400 * 864e5);
  if (newest) {
    const [mo, dd] = monthDayKey(newest).split('-').map(Number);
    const d = new Date(now.getFullYear(), mo - 1, dd);
    if (d > now) d.setFullYear(d.getFullYear() - 1);
    from = new Date(Math.max(from.getTime(), d.getTime() - 10 * 864e5));
  }
  const jobs = [];
  for (const id of ids) {
    let names = await dailyTabNames(id);
    // Tab list not readable: try the last 45 days by name.
    if (!names.length) names = Array.from({ length: 45 }, (_, i) => { const d = new Date(now.getTime() - i * 864e5); return `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}`; });
    for (const tab of names) {
      const day = Number(tab.slice(0, 2)), month = Number(tab.slice(2));
      if (day < 1 || day > 31 || month < 1 || month > 12) continue;
      const d = new Date(now.getFullYear(), month - 1, day);
      if (d > now) d.setFullYear(d.getFullYear() - 1);
      if (d < from || inOverall.has(`${month}-${day}`)) continue;
      jobs.push({ id, tab, key: `${month}-${day}`, label: `${MONTHS[month - 1][0].toUpperCase()}${MONTHS[month - 1].slice(1, 3)} ${day}`, time: d.getTime() });
    }
  }
  const results = new Map();
  let failed = 0;
  let next = 0;
  // A few tabs at a time: Google refuses a burst of requests.
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      if (results.has(job.key) && results.get(job.key).rows.length) continue; // this day came from another file already
      let data = null;
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          const all = await readTab(job.id, job.tab);
          ok = Boolean(all);
          data = all ? dailyTabRows(all, job.tab) : null;
        } catch { ok = false; }
        if (!ok) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
      if (!ok) { failed++; continue; }
      const rows = (data?.rows ?? []).filter((r) => r.bale);
      if (rows.length && !(results.get(job.key)?.rows.length)) results.set(job.key, { label: job.label, rows });
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  const sales = [];
  const days = [];
  let skipped = 0;
  for (const [, { label, rows }] of results) {
    days.push(label);
    for (const r of rows) {
      const k = sig({ user: r.username, code: r.bale, qty: r.items, amount: r.amount, order: r.order });
      if (undated.get(k) > 0) { undated.set(k, undated.get(k) - 1); skipped++; continue; }
      sales.push({ date: r.date || label, code: r.bale, qty: r.items, amount: r.amount, deduction: r.deduction, paid: r.paid, buyer: r.name, user: r.username, order: r.order, mop: r.mop, source: r.source, fromDaily: true });
    }
  }
  return { sales, days, failed, skipped };
}

/** Dashboards: the EXPENSES tab of the LIVE SELLING SALES workbook (DATE, ITEMS, AMOUNT). */
app.get('/api/sheet/expenses', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    const all = await readTab(id, 'EXPENSES');
    const h = (all ?? []).slice(0, 6).findIndex((r) => ['DATE', 'AMOUNT'].every((n) => r.map((x) => x.trim().toUpperCase()).includes(n)));
    if (h < 0) return res.status(404).json({ error: 'No EXPENSES tab with DATE and AMOUNT columns in the LIVE SELLING SALES workbook.' });
    const head = all[h].map((x) => x.trim().toUpperCase());
    const cell = (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : '');
    const rows = all.slice(h + 1).map((r) => ({
      date: cell(r, 'DATE'), item: cell(r, 'ITEMS') || cell(r, 'ITEM'), amount: Number(cell(r, 'AMOUNT').replace(/[^\d.-]/g, '')) || 0,
    })).filter((r) => r.amount);
    res.json({ rows });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/** Dashboards: the LIVE SELLER FEE column of the GCASH tab in the LIVE SELLING SALES workbook. */
app.get('/api/sheet/livefee', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    const all = await readTab(id, 'GCASH');
    // A header may carry extra text on the same row, so the names only have to be contained.
    const find = (r, n) => r.findIndex((x) => x.trim().toUpperCase().startsWith(n));
    const h = (all ?? []).slice(0, 6).findIndex((r) => find(r, 'DATE') >= 0 && find(r, 'LIVE SELLER FEE') >= 0);
    if (h < 0) return res.status(404).json({ error: 'No GCASH tab with DATE and LIVE SELLER FEE columns in the LIVE SELLING SALES workbook.' });
    const dateC = find(all[h], 'DATE');
    const feeC = find(all[h], 'LIVE SELLER FEE');
    const adminC = find(all[h], 'ADMIN FEE');
    const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
    // Only dated rows count, so the total row at the bottom is not added twice.
    const rows = all.slice(h + 1).map((r) => ({
      date: String(r[dateC] ?? '').trim(), amount: num(r[feeC]),
    })).filter((r) => r.date && r.amount);
    // ADMIN FEE beside it in the GCASH tab, when there is that column (null when there is not).
    const admin = adminC >= 0 ? all.slice(h + 1).map((r) => ({ date: String(r[dateC] ?? '').trim(), amount: num(r[adminC]) })).filter((r) => r.date && r.amount) : null;
    res.json({ rows, admin });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/** Live Dashboard: every row of one daily tab, with the columns the dashboard adds up. */
app.get('/api/sheet/rts', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    // Returned orders: daily-tab rows marked RTS (every month and the sales history), not OVERALL.
    // TikTok charges: the TIKTOK RETURN CHARGES table of the RTS tab (the uploaded TikTok report wins in the page).
    const [daily, table] = await Promise.all([
      allDailySales(req.query.months), readTab(id, 'RTS', '&range=H21:J400&headers=0'),
    ]);
    const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
    const digits = (v) => String(v ?? '').replace(/^'/, '').trim().match(/^\d{15,20}$/)?.[0] ?? '';
    const body = daily.rows;
    // An order with some items kept (PAID = YES) is only partly returned.
    const kept = new Set(body.filter((r) => r.paid === 'YES').map((r) => digits(r.order)).filter(Boolean));
    const orders = new Map();
    for (const r of body) {
      if (![r.paid, r.order, r.mop].some((v) => /\bRTS\b/i.test(v || ''))) continue;
      const order = digits(r.order);
      const key = order || `${r.date}|${r.username.toLowerCase()}`;
      const o = orders.get(key) ?? { date: r.date, name: r.name, username: r.username, order, items: 0, amount: 0, full: !kept.has(order) };
      o.items += r.items || 1;
      o.amount += r.amount;
      orders.set(key, o);
    }
    // One charge per order ID, so a line typed twice is not taken off twice.
    const charges = new Map();
    // A date cell without date formatting arrives as a sheet serial number, such as 46334.
    const asDate = (d) => (/^\d{5}$/.test(d)
      ? new Date(Date.UTC(1899, 11, 30) + Number(d) * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : d);
    for (const r of table ?? []) {
      const [date, order, amount] = [asDate(String(r[0] ?? '').trim()), digits(r[1]), Math.abs(num(r[2]))];
      if (date && order && amount && !charges.has(order)) charges.set(order, { date, order, amount });
    }
    // Extra shipping fees come from the uploaded TikTok report (Seller Center), not from a sheet column.
    res.json({ orders: [...orders.values()], charges: [...charges.values()], shipping: [], hasShipping: false, months: daily.months, failed: daily.failed.length });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

app.get('/api/sheet/day', async (req, res) => {
  const id = String(req.query.id ?? '');
  const tab = String(req.query.tab ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  if (!/^\d{4}$/.test(tab)) return res.status(400).json({ error: 'That is not a daily tab name.' });
  try {
    const all = await readTab(id, tab);
    if (!all?.length) return res.status(502).json({ error: 'Could not read the daily tab.' });
    const header = all[0].map((name) => name.trim().toUpperCase());
    const col = (name) => header.indexOf(name);
    const C = Object.fromEntries(['DATE', 'SOLD TO', 'USERNAME', 'ORDER ID', 'SOURCE OF SALES', 'TOTAL ITEM/S', 'AMOUNT', 'EARNING', 'DEDUCTION', 'TOTAL', 'MOP', 'PAID', 'DONE CO', 'ADMIN FEE', 'CAPITAL'].map((n) => [n, col(n)]));
    if (C.USERNAME < 0 || C.AMOUNT < 0) return res.json({ tab, found: false, rows: [] });
    // Downpayment already paid for the row: its own DP column, so DEDUCTION stays for fees and PF discount.
    C.DP = dpColumn(header);
    const cell = (r, n) => (C[n] >= 0 ? String(r[C[n]] ?? '').trim() : '');
    const num = (r, n) => Number(cell(r, n).replace(/[^\d.-]/g, '')) || 0;
    const body = all.slice(1).filter((r) => cell(r, 'USERNAME') || cell(r, 'SOLD TO'));
    // A missing tab comes back as another tab: only accept it when its dates are the tab's day.
    const day = body.map((r) => cell(r, 'DATE')).find(Boolean)?.match(/\b(\d{1,2})\b/)?.[1];
    if (day && Number(day) !== Number(tab.slice(0, 2))) return res.json({ tab, found: false, rows: [] });
    const rows = body.map((r) => ({
      name: cell(r, 'SOLD TO'),
      username: cell(r, 'USERNAME').replace(/^@+/, ''),
      order: cell(r, 'ORDER ID'),
      source: cell(r, 'SOURCE OF SALES'),
      items: num(r, 'TOTAL ITEM/S') || 1,
      amount: num(r, 'AMOUNT'),
      earning: num(r, 'EARNING'),
      deduction: num(r, 'DEDUCTION'),
      dp: num(r, 'DP'),
      total: C.TOTAL >= 0 && cell(r, 'TOTAL') !== '' ? num(r, 'TOTAL') : num(r, 'AMOUNT') + num(r, 'EARNING') - num(r, 'DEDUCTION'),
      mop: cell(r, 'MOP').toUpperCase(),
      paid: cell(r, 'PAID').toUpperCase(),
      done: cell(r, 'DONE CO').toUpperCase(),
      adminFee: num(r, 'ADMIN FEE'),
      capital: C.CAPITAL >= 0 ? num(r, 'CAPITAL') : null,
    }));
    // Capital for the net income: a CAPITAL column in the daily tab, or else the Summary tab's rows for the same date.
    let capitalRows = null;
    let capitalSource = C.CAPITAL >= 0 ? 'daily tab' : '';
    if (!capitalSource) {
      try {
        const sum = await readTab(id, 'Summary');
        const h = (sum?.[0] ?? []).map((n) => n.trim().toUpperCase());
        const k = (n) => h.indexOf(n);
        const date = body.map((r) => cell(r, 'DATE')).find(Boolean);
        if (sum && k('CAPITAL') >= 0 && k('DATE') >= 0 && date) {
          const sc = (r, n) => (k(n) >= 0 ? String(r[k(n)] ?? '').trim() : '');
          const sn = (r, n) => Number(sc(r, n).replace(/[^\d.-]/g, '')) || 0;
          capitalRows = sum.slice(1).filter((r) => sc(r, 'DATE') === date && (sc(r, 'USERNAME') || sc(r, 'SOLD TO'))).map((r) => ({
            order: sc(r, 'ORDER ID'), source: sc(r, 'SOURCE OF SALES'), amount: sn(r, 'AMOUNT'), total: sn(r, 'TOTAL'),
            mop: sc(r, 'MOP').toUpperCase(), paid: sc(r, 'PAID').toUpperCase(), capital: sn(r, 'CAPITAL'),
          }));
          capitalSource = 'Summary tab';
        }
      } catch {
        // No Summary tab: the dashboard shows totals without capital.
      }
    }
    res.json({ tab, found: true, rows, hasDp: C.DP >= 0, capitalRows, capitalSource });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

app.get('/api/sheet/daycounts', async (req, res) => {
  const id = String(req.query.id ?? '');
  const tab = String(req.query.tab ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  if (!/^[\w -]{1,30}$/.test(tab)) return res.status(400).json({ error: 'That is not a tab name.' });
  try {
    const rows = await readTab(id, tab);
    if (!rows) return res.status(502).json({ error: 'Could not read today\'s tab.' });
    // A missing tab comes back as a different tab, so only a daily-tab layout counts.
    const header = (rows[0] ?? []).map((name) => name.trim().toUpperCase());
    const userColumn = header.indexOf('USERNAME');
    if (userColumn < 0 || !header.includes('SOLD TO')) return res.json({ tab, counts: {}, found: false });
    const counts = {};
    for (const row of rows.slice(1)) {
      const key = (row[userColumn] ?? '').trim().replace(/^@+/, '').toLowerCase();
      if (key) counts[key] = (counts[key] ?? 0) + 1;
    }
    res.json({ tab, counts, found: true });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/** Rows of the Summary tab (every day of the month), or null when there is no such tab. */
function summaryRows(all) {
  const header = (all?.[0] ?? []).map((name) => name.trim().toUpperCase());
  const col = (name) => header.indexOf(name);
  if (!all?.length || col('DATE') < 0 || col('USERNAME') < 0 || col('AMOUNT') < 0) return null;
  const dpC = dpColumn(header);
  const cell = (r, n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : '');
  const num = (r, n) => Number(cell(r, n).replace(/[^\d.-]/g, '')) || 0;
  const rows = all.slice(1).filter((r) => cell(r, 'DATE') && (cell(r, 'USERNAME') || cell(r, 'SOLD TO'))).map((r) => ({
    date: cell(r, 'DATE'),
    name: cell(r, 'SOLD TO'),
    username: cell(r, 'USERNAME').replace(/^@+/, ''),
    order: cell(r, 'ORDER ID'),
    source: cell(r, 'SOURCE OF SALES'),
    bale: cell(r, 'BALE CODE'),
    items: num(r, 'TOTAL ITEM/S') || 1,
    amount: num(r, 'AMOUNT'),
    earning: num(r, 'EARNING'),
    deduction: num(r, 'DEDUCTION'),
    dp: dpC >= 0 ? Number(String(r[dpC] ?? '').replace(/[^\d.-]/g, '')) || 0 : 0,
    total: col('TOTAL') >= 0 && cell(r, 'TOTAL') !== '' ? num(r, 'TOTAL') : num(r, 'AMOUNT') + num(r, 'EARNING') - num(r, 'DEDUCTION'),
    mop: cell(r, 'MOP').toUpperCase(),
    paid: cell(r, 'PAID').toUpperCase(),
    done: cell(r, 'DONE CO').toUpperCase(),
    adminFee: num(r, 'ADMIN FEE'),
    capital: col('CAPITAL') >= 0 ? num(r, 'CAPITAL') : null,
  }));
  return { rows, hasCapital: col('CAPITAL') >= 0 };
}

/** Rows of one daily tab for the month view, or null when the tab is missing (a missing tab comes back as another tab). */
function dailyTabRows(all, tab) {
  if (!all?.length) return null;
  const header = all[0].map((name) => name.trim().toUpperCase());
  const col = (name) => header.indexOf(name);
  if (col('USERNAME') < 0 || col('AMOUNT') < 0) return null;
  const dpC = dpColumn(header);
  const cell = (r, n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : '');
  const num = (r, n) => Number(cell(r, n).replace(/[^\d.-]/g, '')) || 0;
  const body = all.slice(1).filter((r) => cell(r, 'USERNAME') || cell(r, 'SOLD TO'));
  const day = body.map((r) => cell(r, 'DATE')).find(Boolean)?.match(/\b(\d{1,2})\b/)?.[1];
  if (day && Number(day) !== Number(tab.slice(0, 2))) return null;
  const rows = body.map((r) => ({
    date: cell(r, 'DATE'),
    name: cell(r, 'SOLD TO'),
    username: cell(r, 'USERNAME').replace(/^@+/, ''),
    order: cell(r, 'ORDER ID'),
    source: cell(r, 'SOURCE OF SALES'),
    bale: cell(r, 'BALE CODE'),
    items: num(r, 'TOTAL ITEM/S') || 1,
    amount: num(r, 'AMOUNT'),
    earning: num(r, 'EARNING'),
    deduction: num(r, 'DEDUCTION'),
    dp: dpC >= 0 ? Number(String(r[dpC] ?? '').replace(/[^\d.-]/g, '')) || 0 : 0,
    total: col('TOTAL') >= 0 && cell(r, 'TOTAL') !== '' ? num(r, 'TOTAL') : num(r, 'AMOUNT') + num(r, 'EARNING') - num(r, 'DEDUCTION'),
    mop: cell(r, 'MOP').toUpperCase(),
    paid: cell(r, 'PAID').toUpperCase(),
    done: cell(r, 'DONE CO').toUpperCase(),
    adminFee: num(r, 'ADMIN FEE'),
    capital: col('CAPITAL') >= 0 ? num(r, 'CAPITAL') : null,
  }));
  return { rows, hasCapital: col('CAPITAL') >= 0 };
}

/** The DP (downpayment) column of a daily tab header, or -1. */
function dpColumn(header) {
  // Any header with DP as a word or DOWN PAYMENT, such as "DP", "DP AMOUNT" or "DOWNPAYMENT (DP)".
  return header.findIndex((name) => /\bDP\b|DOWN\s*-?\s*PAY/.test(name));
}

/** One tab as CSV rows, or null. A missing tab comes back as the first tab, so callers check the layout. */
const TAB_CACHE = new Map();
async function readTab(id, tab, extra = '') {
  if (id === HISTORY_ID) return extra ? null : historyTab(tab);
  const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}${extra}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('csv')) return null;
  return parseCsv(await response.text());
}

/** The older layout: one "JJ RTS" tab with side-by-side tables. */
function namesFromCombinedTab(csv) {
  const [header, ...rows] = csv;
  const tables = findTables(header ?? []);
  // JJ is DATE/NAME/USERNAME, RTS adds AMOUNT, and the table with ORDER ID is cancelled orders.
  const jjTable = tables.find((t) => !('AMOUNT' in t.columns) && !('ORDER ID' in t.columns));
  const rtsTable = tables.find((t) => 'AMOUNT' in t.columns && !('ORDER ID' in t.columns));
  if (!jjTable || !rtsTable) return null;
  return { jj: collectNames(rows, jjTable), rts: collectNames(rows, rtsTable) };
}

/** JJ and RTS buyers from the daily tabs: rows with JJ or RTS in ORDER ID, MOP or PAID. */
async function dailyWatchNames(id, tabs) {
  const out = { jj: new Map(), rts: new Map(), tabs: [] };
  const results = await Promise.all(tabs.map(async (tab) => {
    try { return { tab, data: dailyTabRows(await readTab(id, tab), tab) }; } catch { return null; }
  }));
  const word = (w) => new RegExp(`\\b${w}\\b`, 'i');
  for (const result of results) {
    if (!result?.data) continue;
    out.tabs.push(result.tab);
    for (const r of result.data.rows) {
      const marks = `${r.order} ${r.mop} ${r.paid}`;
      const list = word('CANCELL?ED').test(marks) ? null : word('RTS').test(marks) ? out.rts : word('JJ').test(marks) ? out.jj : null;
      if (!list || !/^[a-zA-Z0-9._]{2,24}$/.test(r.username)) continue;
      const key = r.username.toLowerCase();
      const person = list.get(key) ?? { username: r.username, name: '', count: 0, amount: 0, date: '' };
      person.count += 1;
      person.amount += r.amount;
      person.name = r.name || person.name;
      person.date = r.date || person.date;
      list.set(key, person);
    }
  }
  return { jj: [...out.jj.values()], rts: [...out.rts.values()], tabs: out.tabs };
}

/** One list from two: the same buyer in both keeps the larger count, so a JJ copied to the JJ tab is not counted twice. */
function mergeNames(a, b) {
  const people = new Map(a.map((p) => [p.username.toLowerCase(), { ...p }]));
  for (const p of b) {
    const key = p.username.toLowerCase();
    const had = people.get(key);
    if (!had) { people.set(key, { ...p }); continue; }
    had.count = Math.max(had.count, p.count);
    had.amount = Math.max(had.amount || 0, p.amount || 0);
    had.name = had.name || p.name;
    had.date = p.date || had.date;
  }
  return [...people.values()];
}

/** The newer layout: a JJ tab and an RTS tab. Either may have no header row, in which case it is DATE, NAME, USERNAME. */
function namesFromOwnTab(csv) {
  if (!csv?.length) return null;
  const header = csv[0].map((name) => name.trim().toUpperCase());
  if (header.includes('USERNAME')) {
    const columns = {};
    header.forEach((name, column) => { if (name && !(name in columns)) columns[name] = column; });
    if ('ORDER ID' in columns || 'SOLD TO' in columns) return null; // a sales tab, not a list
    return collectNames(csv.slice(1), { columns });
  }
  // No header: only trust it when the first column holds dates, so a different tab is not read by mistake.
  if (!/^\d{4}-\d{1,2}-\d{1,2}|^\d{1,2}\/\d{1,2}\/\d{2,4}/.test((csv[0][0] ?? '').trim())) return null;
  return collectNames(csv, { columns: { DATE: 0, NAME: 1, USERNAME: 2 } });
}

app.get('/api/sheet/watchlists', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  // The month's daily tabs too: a row marked JJ or RTS there is remembered without copying it to the JJ / RTS tab.
  const tabs = [...new Set(String(req.query.tabs ?? '').split(',').filter((t) => /^\d{4}$/.test(t)))].slice(0, 31);
  try {
    const [[combined, jjTab, rtsTab], daily] = await Promise.all([
      Promise.all(['JJ RTS', 'JJ', 'RTS'].map((tab) => readTab(id, tab).catch(() => null))),
      dailyWatchNames(id, tabs),
    ]);
    if (!combined && !jjTab && !rtsTab && !daily.jj.length && !daily.rts.length) {
      return res.status(502).json({ error: 'Could not open the sheet. Check the link, and that anyone with the link can view it.' });
    }
    let lists = combined && namesFromCombinedTab(combined);
    if (!lists) {
      const jj = namesFromOwnTab(jjTab);
      const rts = namesFromOwnTab(rtsTab);
      if (!jj && !rts && !daily.jj.length && !daily.rts.length) return res.status(502).json({ error: 'Could not find the JJ and RTS tabs (or a JJ RTS tab), so the lists were left as they are.' });
      lists = { jj: jj ?? [], rts: rts ?? [] };
    }
    const fromTabs = { jj: lists.jj.length, rts: lists.rts.length };
    lists = { jj: mergeNames(lists.jj, daily.jj), rts: mergeNames(lists.rts, daily.rts) };
    if (!lists.jj.length && !lists.rts.length) return res.status(502).json({ error: 'The JJ and RTS lists came back empty, so they were left as they are.' });
    res.json({ ...lists, fromTabs, fromDaily: { jj: daily.jj.length, rts: daily.rts.length, tabs: daily.tabs } });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets. Check the internet connection.' });
  }
});

/* ---------- the sheet's tabs, for the in-app sheet editor ---------- */

/** Undoes the JavaScript string escapes Google uses in the tab names on the htmlview page. */
function unescapeJs(text) {
  return text
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(.)/g, '$1');
}

/** Each tab's name and gid, so the app can open a tab by name. Works when the sheet is shared "Anyone with the link". */
app.get('/api/sheet/tabs', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  if (id === HISTORY_ID) return res.json({ tabs: historyTabNames().map((name) => ({ name, gid: '' })) });
  try {
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${id}/htmlview`, { signal: AbortSignal.timeout(15000) });
    const html = await response.text();
    const tabs = [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)",[^}]*?gid: "(\d+)"/g)]
      .map(([, name, gid]) => ({ name: unescapeJs(name), gid }));
    res.json({ tabs });
  } catch {
    res.json({ tabs: [] });
  }
});

/* ---------- printed labels to the daily tab ---------- */

/** A sheet ID, '' when none was given (the script then uses its own sheet), or null when it is malformed. */
function sheetIdFrom(value) {
  const id = String(value ?? '').trim();
  if (!id) return '';
  return /^[a-zA-Z0-9_-]{20,100}$/.test(id) ? id : null;
}

/** Screenshot proof: the picture goes to the sheet script, which saves it in Google Drive and returns its id. */
app.post('/api/sheet/proof', express.json({ limit: '4mb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url, name, image } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) {
    return res.json({ ok: false, error: 'The Daily tab script link in Settings is missing or not an /exec link.' });
  }
  if (typeof image !== 'string' || !/^[A-Za-z0-9+/=]{100,4000000}$/.test(image)) return res.json({ ok: false, error: 'No picture to save.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'proof', name: String(name || 'proof.jpg').slice(0, 120), image }),
      signal: AbortSignal.timeout(30000),
    });
    const text = await response.text();
    let result;
    try { result = JSON.parse(text); } catch { return res.json({ ok: false, error: 'Google did not accept the picture. Check the script is deployed with access set to Anyone.' }); }
    // An older script treats the picture as a buyer row and answers "Missing tab".
    if (!result.ok && /Missing tab/i.test(result.error || '')) result.error = 'The sheet script must be updated to version 5 (google-sheet-script/Code.gs) to save screenshots.';
    res.json(result);
  } catch {
    res.json({ ok: false, error: 'Could not reach Google. Check the internet connection.' });
  }
});

app.post('/api/sheet/append', express.json({ limit: '8kb' }), async (req, res) => {
  // Other websites open in the browser must not be able to write to the sheet.
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url, id, tab, name, username } = req.body ?? {};
  const mop = /^[\w ]{1,20}$/.test(String(req.body?.mop ?? '')) ? String(req.body.mop) : '';
  const deduction = Math.max(0, Math.min(1000000, Number(req.body?.deduction) || 0));
  const amount = Math.max(0, Math.min(1000000, Number(req.body?.amount) || 0));
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) {
    return res.json({ ok: false, error: 'That is not a Google Apps Script web app link. It should end in /exec.' });
  }
  const sheet = sheetIdFrom(req.body?.sheet);
  if (sheet === null) return res.json({ ok: false, error: 'The Google Sheet link in Settings does not look right.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      // The script writes to this sheet, so a new month only needs the new sheet link in Settings.
      body: JSON.stringify({ id, tab, name, username, amount, mop, deduction, sheet }),
      signal: AbortSignal.timeout(30000),
    });
    const text = await response.text();
    try {
      res.json(JSON.parse(text));
    } catch {
      res.json({ ok: false, error: 'Google did not accept the request. Check the script is deployed with access set to Anyone.' });
    }
  } catch {
    res.json({ ok: false, error: 'Could not reach Google. Check the internet connection.' });
  }
});

/** Notes on the USERNAME cells, which hold the other account a buyer checked out with. Read by the sheet's own script. */
app.post('/api/sheet/notes', express.json({ limit: '8kb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url, tabs } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) {
    return res.json({ ok: false, error: 'That is not a Google Apps Script web app link.' });
  }
  const sheet = sheetIdFrom(req.body?.sheet);
  if (sheet === null) return res.json({ ok: false, error: 'The Google Sheet link in Settings does not look right.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'notes', sheet, tabs: Array.isArray(tabs) ? tabs.slice(0, 20).map(String) : [] }),
      signal: AbortSignal.timeout(30000),
    });
    const body = JSON.parse(await response.text());
    // An older copy of the script treats this as a row to add and answers with an error instead.
    if (!body.notes) return res.json({ ok: false, error: 'The Google script needs updating to read notes.' });
    res.json(body);
  } catch {
    res.json({ ok: false, error: 'Could not read the notes from Google.' });
  }
});

/**
 * Every buyer who ever mined (daily tabs of every month + the sales history), for the OLD / NEW MINER tag on a
 * pinned buyer: per username (and per name, for old rows with no username) the live days (tabs), items and amounts.
 */
app.get('/api/sheet/buyers', async (req, res) => {
  try {
    const daily = await allDailySales(req.query.months);
    const buyers = {};
    for (const r of daily.rows) {
      if (/\bCANCELL?ED\b/i.test(`${r.paid} ${r.order} ${r.mop}`)) continue;
      const keys = [r.username && `@${r.username.toLowerCase()}`, r.name && `name:${r.name.trim().toLowerCase()}`].filter(Boolean);
      for (const key of keys) {
        const b = buyers[key] ?? (buyers[key] = { tabs: [], items: 0, amount: 0, paidItems: 0, paidAmount: 0, jj: 0 });
        if (!b.tabs.includes(r.tab)) b.tabs.push(r.tab);
        b.items += r.items || 1;
        b.amount += r.amount;
        if (r.paid === 'YES') { b.paidItems += r.items || 1; b.paidAmount += r.amount; }
        if (/\bJJ\b/i.test(`${r.paid} ${r.order} ${r.mop}`)) b.jj += r.items || 1;
      }
    }
    res.json({ buyers, months: daily.months, failed: daily.failed.length });
  } catch {
    res.status(502).json({ error: 'Could not read the daily tabs.' });
  }
});

/**
 * Every daily tab of the months asked ("2026-12:ID,2026-11:ID"), as read here, for the page to copy into the
 * DAILY TABS COPY tab: the phone then reads one tab instead of 30.
 */
app.get('/api/sheet/dailycopy', async (req, res) => {
  const months = [];
  for (const part of String(req.query.months || '').split(',')) {
    const [key, id] = part.split(':').map((x) => x.trim());
    if (/^\d{4}-\d{2}$/.test(key) && /^[a-zA-Z0-9_-]{20,100}$/.test(id || '')) months.push([key, id]);
  }
  const jobs = [];
  for (const [key, id] of months.slice(0, 3)) {
    const names = await dailyTabNames(id);
    if (!names.length) return res.json({ ok: false, error: `Could not list the tabs of ${key}.` });
    for (const tab of names.filter((t) => t.slice(2) === key.slice(5))) jobs.push({ key, id, tab });
  }
  const tabs = [];
  let next = 0, failed = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      let rows = null;
      for (let attempt = 0; attempt < 3 && !rows; attempt++) {
        try { rows = await readDailyTab(job.id, job.tab); } catch { rows = null; }
        if (!rows) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
      if (rows) tabs.push({ month: job.key, tab: job.tab, rows }); else failed++;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  // A tab that could not be read is left out, so the phone reads that one live.
  res.json({ ok: true, tabs, failed });
});

/** The sales history (June 1 - Nov 3, 2026) for the page to copy into the DAILY HISTORY tab for the phone. */
app.get('/api/sheet/history', (_req, res) => {
  const h = historyBook();
  res.json({ version: `${h.year}-${Object.keys(h.tabs || {}).length}-${Object.values(h.tabs || {}).reduce((n, t) => n + t.length, 0)}`, header: h.header, tabs: h.tabs });
});

/** Copies a whole table into DAILY HISTORY or TIKTOK INCOME of the LIVE SELLING SALES workbook, through the sheet script. */
app.post('/api/sheet/sync', express.json({ limit: '10mb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url, tab, header, rows } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) {
    return res.json({ ok: false, error: 'That is not a Google Apps Script web app link.' });
  }
  if (!['DAILY HISTORY', 'TIKTOK INCOME', 'APP SETTINGS', 'DAILY TABS COPY'].includes(tab) || !Array.isArray(header) || !Array.isArray(rows)) return res.json({ ok: false, error: 'Nothing to copy.' });
  const sheet = sheetIdFrom(req.body?.sheet);
  if (!sheet) return res.json({ ok: false, error: 'The LIVE SELLING SALES link (Bales → Bale list) does not look right.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'sync', sheet, tab, header, rows }),
      signal: AbortSignal.timeout(120000),
    });
    const body = JSON.parse(await response.text());
    // An older copy of the script treats this as a row to add and answers with an error instead.
    if (!body.ok || body.tab !== tab) return res.json({ ok: false, error: body.error && body.tab ? body.error : 'The Google script needs updating (version 8) to copy tabs for the phone.' });
    res.json(body);
  } catch {
    res.json({ ok: false, error: 'Could not reach the Google script.' });
  }
});

/* ---------- Facebook: turns a short Graph API Explorer token into a Page token that does not expire ---------- */

const GRAPH = 'https://graph.facebook.com/v21.0';

async function graph(pathname, params) {
  const url = new URL(`${GRAPH}/${pathname}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) throw new Error(body?.error?.message || `Facebook error ${response.status}`);
  return body;
}

app.post('/api/facebook/setup', express.json({ limit: '8kb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const appId = String(req.body?.appId ?? '').trim();
  const appSecret = String(req.body?.appSecret ?? '').trim();
  const userToken = String(req.body?.userToken ?? '').trim();
  if (!/^\d+$/.test(appId)) return res.json({ ok: false, error: 'The App ID is the number at the top of your app in developers.facebook.com.' });
  if (!appSecret) return res.json({ ok: false, error: 'Paste the App secret from App settings → Basic.' });
  if (!userToken) return res.json({ ok: false, error: 'Paste the token from Graph API Explorer.' });
  try {
    const me = await graph('me', { fields: 'id,name', metadata: '1', access_token: userToken });
    if (me.metadata?.type === 'page') {
      return res.json({ ok: false, error: 'That is a Page token. In Graph API Explorer, pick your own name under "User or Page", click Generate Access Token, and copy that one.' });
    }
    const exchanged = await graph('oauth/access_token', {
      grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: userToken,
    });
    // Page tokens fetched with a long-lived user token do not expire.
    const accounts = await graph('me/accounts', { fields: 'id,name,access_token', limit: '100', access_token: exchanged.access_token });
    const pages = (accounts.data ?? []).filter((p) => p.access_token).map((p) => ({ id: p.id, name: p.name, token: p.access_token }));
    if (!pages.length) {
      return res.json({ ok: false, error: 'No Pages came back. When Facebook asked, tick your Page and add the pages_show_list permission, then generate the token again.' });
    }
    res.json({ ok: true, pages });
  } catch (err) {
    res.json({ ok: false, error: err.name === 'TimeoutError' ? 'Facebook did not answer. Check the internet connection.' : err.message });
  }
});

/** The live running on the Page right now, so the seller does not have to copy its video ID. */
async function findFacebookLive(token) {
  const page = await graph('me', { fields: 'id,name', access_token: token });
  const lives = await graph('me/live_videos', {
    broadcast_status: '["LIVE"]', fields: 'id,video{id}', limit: '5', access_token: token,
  });
  const live = lives.data?.[0];
  if (!live) throw new Error(`No live is running on ${page.name} right now. Start the live as the Page, wait a few seconds, then connect.`);
  return live.video?.id || live.id;
}


  return { findFacebookLive: typeof findFacebookLive === 'function' ? findFacebookLive : null };
};
