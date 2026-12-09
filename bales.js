/* ---------- Bales: the Bale Profit Calculator inside the app ---------- */
// Same layout and math as the Bale Profit Calculator page:
//   My bales (sell the rest at one price) · TikTok fee table · Single item calculator + payout slip · If you sell lower.
// Figures come from the LIVE SELLING SALES workbook (Bales -> workbook link):
//   BALE SETTINGS  which bales are listed (STATUS = ADDED), starting stock (TOTAL PCS), BALE COST and CAPITAL PER PC
//   OVERALL        every sale, the one source of truth for bale sales: ITEM CODE, TOTAL ITEM/S, AMOUNT, DEDUCTION, PAID
// Only PAID = YES counts as sold. Unpaid, JJ and cancelled pieces count as items left.
// The figures follow OVERALL: read again each time the window opens and on Update from Google Sheet.
(() => {
  // The seller's own bales and workbook link, shown until BALE SETTINGS is read. The list then follows its ADDED rows.
  const DEFAULT_LIST = []; // On the phone: filled from BALE SETTINGS.
  const DEFAULT_WORKBOOK = '';
  const DEFAULT_RATES = { comm: 7.3, svc: 5.5, grow: 1.5, txn: 2.24, proc: 5 };
  const DEFAULT_CFG = {
    workbook: DEFAULT_WORKBOOK,
    allprice: 150, bmode: 'cod', bdisc: 10, bpct: 30, ft: '59, 69, 79, 89, 99, 109, 119, 129',
    name: '', mode: 'cod', disc: 10, price: 150, minprofit: 10, step: 10, rates: { ...DEFAULT_RATES },
  };
  delete S.bales; // from the first version of this window
  const cfg = S.baleCfg = { ...DEFAULT_CFG, ...(S.baleCfg?.ft ? S.baleCfg : {}) };
  if (!cfg.workbook) cfg.workbook = DEFAULT_WORKBOOK;
  cfg.rates = { ...DEFAULT_RATES, ...(cfg.rates || {}) };
  if (!Array.isArray(S.baleList)) S.baleList = DEFAULT_LIST.map((b) => ({ ...b }));
  // A bale added to the built-in list later is added once to a list already saved.
  const LIST_VERSION = 2;
  if ((S.baleListVersion || 1) < LIST_VERSION) {
    for (const b of DEFAULT_LIST) if (!S.baleList.some((x) => String(x.code).toUpperCase() === b.code.toUpperCase())) S.baleList.push({ ...b });
    S.baleListVersion = LIST_VERSION;
  }
  // Last figures read from the sheets, so the window opens with them right away.
  let bales = S.baleList.map((b) => ({ ...b, ...(S.baleFigures?.[b.code] || {}) }));
  let selected = new Set();
  let loading = false;

  const n0 = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  const sym = () => S.currencySymbol || '₱';
  const peso = (v) => `${v < 0 ? '−' : ''}${sym()}${Math.abs(v).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const pesoInt = (v) => { const a = Math.abs(v); return `${v < 0 ? '−' : ''}${sym()}${a.toLocaleString('en-PH', Number.isInteger(r2(a)) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
  const key = (v) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const set = (id, text, cls) => { const node = $(id); if (!node) return; node.textContent = text; if (cls !== undefined) node.className = cls; };
  const td = (text, cls, label) => el('td', { class: cls, text, 'data-label': label });

  /* ---------- fees ---------- */
  function settings(pf, disc, capital) {
    const r = cfg.rates;
    return { capital, comm: n0(r.comm) / 100, svc: n0(r.svc) / 100, grow: n0(r.grow) / 100, txn: n0(r.txn) / 100, procFee: n0(r.proc), pf, disc: Math.max(0, disc) };
  }
  // COD: TikTok fees, 1 piece per order, ₱0 buyer shipping. PF: paid to you, only the PF discount.
  function calc(price, s) {
    if (s.pf) {
      const disc = Math.min(price, s.disc), payout = r2(price - disc), profit = r2(payout - s.capital);
      return { price, pf: true, disc, comm: 0, svc: 0, grow: 0, txn: 0, proc: 0, fees: disc, payout, profit, margin: price > 0 ? profit / price : 0 };
    }
    const comm = r2(price * s.comm), svc = r2(price * s.svc), grow = r2(price * s.grow), txn = r2(price * s.txn), proc = r2(s.procFee);
    const fees = r2(comm + svc + grow + txn + proc), payout = r2(price - fees), profit = r2(payout - s.capital);
    return { price, comm, svc, grow, txn, proc, fees, payout, profit, margin: price > 0 ? profit / price : 0 };
  }
  // Lowest whole-peso price whose profit >= target.
  function lowestPrice(target, s) {
    if (s.pf) return Math.max(0, Math.ceil(r2(s.capital + target + s.disc)));
    const pct = s.comm + s.svc + s.grow + s.txn;
    if (pct >= 1) return null;
    let p = Math.max(0, Math.floor((s.capital + target + s.procFee) / (1 - pct)) - 2);
    for (let i = 0; i < 20; i++, p++) if (calc(p, s).profit >= target) return p;
    return p;
  }
  // Per-piece profit for the rest of a bale under the chosen payment type (COD, PF or a mix).
  function baleCalc(p, cap) {
    const share = cfg.bmode === 'pf' ? 1 : cfg.bmode === 'mix' ? Math.min(100, Math.max(0, n0(cfg.bpct))) / 100 : 0;
    const cod = calc(p, settings(false, 0, cap)), pf = calc(p, settings(true, n0(cfg.bdisc), cap));
    return { profit: r2(cod.profit * (1 - share) + pf.profit * share), cod, pf };
  }

  /* ---------- bale figures ---------- */
  const baleCost = (b) => (n0(b.cost) > 0 ? n0(b.cost) : n0(b.cap) * n0(b.pcs));
  const netOf = (b) => n0(b.gross) - n0(b.fees);
  const recOf = (b) => { const cost = baleCost(b); return cost > 0 ? netOf(b) / cost : 0; };
  /** The bale an item code belongs to: the same code, or else the longest bale code inside it. */
  function baleFor(code, list) {
    const ic = key(code);
    if (!ic) return null;
    return list.find((b) => key(b.code) === ic) || list.filter((b) => ic.includes(key(b.code))).sort((p, q) => key(q.code).length - key(p.code).length)[0] || null;
  }

  /** The list follows BALE SETTINGS: ADDED bales come in, bales no longer ADDED go out, bales removed in the app stay out. */
  function syncList(rows) {
    const hasStatus = rows.some((x) => x.status);
    const added = rows.filter((x) => !hasStatus || x.status === 'ADDED');
    const inSheet = new Set(rows.map((x) => key(x.code)));
    const active = new Set(added.map((x) => key(x.code)));
    const removed = new Set((S.baleRemoved || []).map(key));
    const seen = new Set();
    S.baleList = [...S.baleList, ...added.map((x) => ({ code: x.code, pcs: x.pcs, cost: x.cost, cap: x.cap }))].filter((b) => {
      const k = key(b.code);
      if (!k || seen.has(k) || removed.has(k) || (inSheet.has(k) && !active.has(k))) return false;
      seen.add(k);
      return true;
    });
  }

  async function update() {
    const note = $('blGsNote');
    const id = String(cfg.workbook).match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
    if (!id) { note.className = 'dim tiny pinkText'; note.textContent = 'Paste the full Google Sheets link of your LIVE SELLING SALES workbook.'; return; }
    loading = true;
    $('blGsBtn').disabled = true;
    note.className = 'dim tiny';
    note.textContent = 'Reading BALE SETTINGS and the daily tabs of every month… (the first time takes a little while)';
    try {
      // Paid sales: the daily tabs of every month's sheet (and the sales history), not OVERALL.
      const response = await fetch(`/api/sheet/bales?id=${encodeURIComponent(id)}&months=${encodeURIComponent(typeof salesMonthsParam === 'function' ? salesMonthsParam() : '')}`);
      const book = await response.json();
      if (!response.ok) throw new Error(book.error || 'Could not read the workbook.');
      syncList(book.bales);
      // Starting stock, bale cost and capital per piece from BALE SETTINGS (the ADDED row when a bale is listed twice).
      const list = S.baleList;
      for (const b of list) {
        const rows = book.bales.filter((x) => key(x.code) === key(b.code));
        const row = rows.find((x) => x.status === 'ADDED') || rows[rows.length - 1];
        if (row) Object.assign(b, { code: row.code, pcs: row.pcs, cost: row.cost, cap: row.cap || (row.pcs ? r2(row.cost / row.pcs) : 0) });
      }
      // Paid sales: every PAID = YES row of OVERALL.
      const agg = new Map(list.map((b) => [b.code, { sold: 0, gross: 0, fees: 0 }]));
      const add = (code, qty, amount, deduction) => {
        const b = baleFor(code, list);
        if (!b) return;
        const g = agg.get(b.code);
        g.sold += qty; g.gross += qty * amount; g.fees += deduction;
      };
      let overallRows = 0, dailyRows = 0;
      for (const r of book.sales) {
        if (r.paid !== 'YES') continue;
        add(r.code, r.qty, r.amount, r.deduction);
        overallRows++;
        if (r.fromDaily) dailyRows++;
      }
      // The newest date in OVERALL, so it is clear how far the sales go.
      const lastDate = book.sales.map((r) => ({ r, d: parseDay(r.date) })).filter((x) => x.d).sort((a, b) => b.d - a.d)[0]?.r.date || '';
      allSales = book.sales;
      const figures = {};
      for (const b of list) {
        const g = agg.get(b.code), cap = n0(b.pcs) > 0 ? baleCost(b) / n0(b.pcs) : n0(b.cap);
        figures[b.code] = { left: Math.max(0, n0(b.pcs) - g.sold), gross: r2(g.gross), fees: r2(g.fees), earned: r2(g.gross - g.fees - cap * g.sold) };
      }
      S.baleFigures = figures;
      S.baleUpdated = Date.now();
      saveSettings();
      bales = list.map((b) => ({ ...b, ...figures[b.code] }));
      note.className = 'dim tiny okText';
      note.textContent = `Updated ${plural(list.length, 'bale')} · ${new Date().toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${overallRows} paid rows from ${plural(book.fromDaily?.days || 0, 'daily tab')}${book.fromDaily?.months?.length ? ` (${book.fromDaily.months[0]} to ${book.fromDaily.months.at(-1)})` : ''}${book.fromDaily?.failed ? ` · ${plural(book.fromDaily.failed, 'tab')} could not be read, click Update again` : ''}${lastDate ? `, sales up to ${lastDate}` : ''}`;
    } catch (err) {
      note.className = 'dim tiny pinkText';
      note.textContent = oldServerHint(err);
    } finally {
      loading = false;
      $('blGsBtn').disabled = false;
      buildBales();
      syncFromBale();
      render();
      fillReportPicker();
      renderReport();
    }
  }

  /* ---------- My bales ---------- */
  function buildBales() {
    // Sorted by capital recovered, closest to 100% first. Fully recovered bales get their own table.
    const byRec = bales.map((b, i) => ({ b, i })).sort((x, y) => recOf(y.b) - recOf(x.b) || x.b.code.localeCompare(y.b.code));
    const open = byRec.filter(({ b }) => recOf(b) < 1), done = byRec.filter(({ b }) => recOf(b) >= 1);
    const name = (b, i) => el('td', { class: 'code' }, el('b', { text: b.code }), el('span', { class: 'sub' }, el('button', { class: 'baleLink', type: 'button', data: { use: String(i) }, text: 'Open in calculator' }), ' · ', el('button', { class: 'baleLink', type: 'button', data: { report: b.code }, text: 'Sales report' })));
    $('blRows').replaceChildren(...open.map(({ b, i }) => el('tr', { id: `bl-row-${i}` }, name(b, i),
      ...['sold', 'left', 'be', 'pp', 'rest', 'earn', 'total', 'rec'].map((f) => el('td', { id: `bl-${f}-${i}` })))));
    $('blDoneRows').replaceChildren(...done.map(({ b, i }) => el('tr', { id: `bl-row-${i}` }, name(b, i),
      ...['sold', 'left', 'back', 'above', 'pay', 'cash', 'earn', 'total'].map((f) => el('td', { id: `bl-d-${f}-${i}` })))));
    $('blDoneWrap').hidden = !done.length;
    $('blOpenH').hidden = !done.length;
    $('blOpenWrap').hidden = !open.length;
    const order = bales.map((b, i) => ({ b, i })).sort((x, y) => Math.min(1, recOf(y.b)) - Math.min(1, recOf(x.b)) || recOf(y.b) - recOf(x.b));
    $('blEdit').replaceChildren(...order.map(({ b, i }) => el('tr', {},
      el('td', {}, el('b', { text: b.code })), td(String(n0(b.pcs))), td(peso(n0(b.cap))), td(peso(r2(baleCost(b)))), td(peso(r2(netOf(b)))),
      td(`${Math.round(Math.min(1, recOf(b)) * 100)}%`), td(baleCost(b) - netOf(b) > 0 ? peso(r2(baleCost(b) - netOf(b))) : '—'),
      el('td', {}, el('button', { class: 'baleLink', type: 'button', data: { del: String(i) }, text: 'Remove' })))));
    selected = new Set([...selected].filter((c) => bales.some((b) => b.code === c)));
    drawChips();
    const cur = $('bcName').value || cfg.name;
    $('bcName').replaceChildren(...bales.map((b) => el('option', { value: b.code, text: b.code })));
    if (bales.some((b) => b.code === cur)) $('bcName').value = cur;
  }
  function drawChips() {
    const one = selected.size === 1 ? [...selected][0] : '';
    $('blSel').replaceChildren(el('option', { value: '', text: 'All bales' }),
      ...(selected.size > 1 ? [el('option', { value: '__multi', disabled: '', text: `${selected.size} bales picked below` })] : []),
      ...bales.map((b) => el('option', { value: b.code, text: b.code })));
    $('blSel').value = selected.size > 1 ? '__multi' : one;
    const open = bales.filter((b) => recOf(b) < 1).map((b) => b.code), done = bales.filter((b) => recOf(b) >= 1).map((b) => b.code);
    const same = (list) => list.length > 0 && list.length === selected.size && list.every((c) => selected.has(c));
    const chip = (text, data, on, cls = '') => el('button', { type: 'button', class: `chipBtn ${cls} ${on ? 'activeOn' : ''}`, data, text });
    $('blChips').replaceChildren(el('span', { class: 'dim tiny', text: 'SHOW' }),
      chip('All', { chip: 'all' }, selected.size === 0),
      ...bales.map((b) => chip(b.code, { chip: 'b', code: b.code }, selected.has(b.code))),
      el('span', { class: 'dim', text: '|' }),
      chip('Still recovering', { chip: 'open' }, same(open), 'quiet'),
      chip('Recovered', { chip: 'done' }, same(done), 'quiet'));
  }
  function renderBales() {
    const bm = cfg.bmode;
    $('blDiscF').hidden = bm === 'cod'; $('blPctF').hidden = bm !== 'mix'; $('blFeeF').hidden = bm === 'pf';
    set('blFee', `−${peso(calc(n0(cfg.allprice), settings(false, 0, 0)).fees)}`);
    if (bales.length && !$('bl-row-0')) buildBales();
    const done = { n: 0, back: 0, above: 0, cash: 0, total: 0 };
    const T = { left: 0, pcs: 0, sold: 0, gross: 0, soFar: 0, rest: 0, total: 0, cost: 0, paid: 0, n: 0, beW: 0, beS: 0 };
    bales.forEach((b, i) => {
      const left = Math.max(0, n0(b.left)), cap = n0(b.cap), earned = n0(b.earned), pcs = Math.max(n0(b.pcs), left);
      const c = baleCalc(n0(cfg.allprice), cap);
      let be = Math.max(0, Math.floor(cap));
      while (baleCalc(be, cap).profit < 0 && be < 100000) be++;
      const sold = pcs - left, rest = r2(c.profit * left), total = r2(earned + rest);
      const cost = r2(baleCost(b)), paid = r2(netOf(b)), rec = cost > 0 ? paid / cost : 0;
      const show = selected.size === 0 || selected.has(b.code);
      const tr = $(`bl-row-${i}`);
      if (tr) tr.hidden = !show;
      if (!show) return;
      T.n++; T.beW += be * left; T.beS += be;
      T.left += left; T.pcs += pcs; T.sold += sold; T.gross += n0(b.gross); T.soFar += earned; T.rest += rest; T.total += total; T.cost += cost; T.paid += paid;
      if ($(`bl-d-sold-${i}`)) {
        // Capital is back: what each piece pays out after fees (or the PF discount) is all income now.
        const pay = baleCalc(n0(cfg.allprice), 0).profit, cash = r2(pay * left), above = r2(paid - cost);
        done.n++; done.back += cost; done.above += above; done.cash += cash; done.total += total;
        set(`bl-d-sold-${i}`, String(sold));
        set(`bl-d-left-${i}`, String(left));
        set(`bl-d-back-${i}`, pesoInt(cost), 'okText');
        set(`bl-d-above-${i}`, pesoInt(above), above < 0 ? 'pinkText' : 'okText');
        set(`bl-d-pay-${i}`, peso(pay), pay < 0 ? 'pinkText' : 'okText');
        set(`bl-d-cash-${i}`, pesoInt(cash), cash < 0 ? 'pinkText' : 'okText');
        set(`bl-d-earn-${i}`, pesoInt(earned), earned < 0 ? 'pinkText' : 'okText');
        $(`bl-d-total-${i}`).replaceChildren(el('b', { class: total < 0 ? 'pinkText' : 'okText', text: pesoInt(total) }));
        return;
      }
      set(`bl-sold-${i}`, String(sold));
      set(`bl-left-${i}`, String(left));
      set(`bl-be-${i}`, pesoInt(be));
      set(`bl-pp-${i}`, peso(c.profit), c.profit < 0 ? 'pinkText' : 'okText');
      set(`bl-rest-${i}`, pesoInt(rest), rest < 0 ? 'pinkText' : 'okText');
      set(`bl-earn-${i}`, pesoInt(earned), earned < 0 ? 'pinkText' : 'okText');
      $(`bl-total-${i}`).replaceChildren(el('b', { class: total < 0 ? 'pinkText' : 'okText', text: pesoInt(total) }));
      $(`bl-rec-${i}`).replaceChildren(`${Math.min(100, Math.round(rec * 100))}%`,
        el('span', { class: 'sub', text: rec >= 1 ? 'Recovered' : `${pesoInt(r2(cost - paid))} to go` }),
        el('span', { class: 'baleBar' }, el('i', { class: rec >= 1 ? '' : 'part', style: `width:${Math.max(0, Math.min(100, rec * 100))}%` })));
    });
    $('blFoot').replaceChildren(el('tr', {},
      el('td', {}, el('b', { text: selected.size === 0 ? 'All bales' : selected.size === 1 ? [...selected][0] : `${T.n} bales` })),
      td(String(T.sold)), td(String(T.left)),
      el('td', { title: 'Average break-even, weighted by items left', text: T.n ? `${pesoInt(Math.ceil(T.left > 0 ? T.beW / T.left : T.beS / T.n))} avg` : '' }),
      td(''), td(pesoInt(r2(T.rest))), td(pesoInt(r2(T.soFar))), td(pesoInt(r2(T.total))), td(`${T.cost > 0 ? Math.round(T.paid / T.cost * 100) : 0}%`)));
    $('blDoneWrap').hidden = !done.n;
    $('blOpenH').hidden = !done.n || T.n === done.n;
    set('blDoneSum', done.n ? `${plural(done.n, 'bale')} shown · ${pesoInt(r2(done.back))} capital back · ${pesoInt(r2(done.above))} profit above capital · ${pesoInt(r2(done.cash))} more if the rest sells at ${pesoInt(n0(cfg.allprice))}` : '');
    const getPc = baleCalc(n0(cfg.allprice), 0).profit, netPc = T.left > 0 ? r2(T.rest / T.left) : 0;
    set('blGet', peso(getPc));
    set('blGetL', bm === 'pf' ? 'After discount' : 'After fees');
    set('blNet', peso(netPc), netPc < 0 ? 'pinkText' : 'okText');
    set('blNetL', T.n > 1 ? 'Less capital (avg)' : 'Less capital');
    const kpi = (label, value, sub, cls = '') => el('div', { class: `dashTile ${cls}` }, el('span', { class: 'dashLabel', text: label }), el('b', { text: value }), el('span', { class: 'dashSub', text: sub }));
    $('blKpis').replaceChildren(
      kpi('Capital in bales', pesoInt(r2(T.cost)), `${T.cost > 0 ? Math.round(Math.min(1, T.paid / T.cost) * 100) : 0}% recovered · ${pesoInt(r2(Math.max(0, T.cost - T.paid)))} to go`),
      kpi('Sold amount (after TikTok fees)', pesoInt(r2(T.paid)), `${pesoInt(r2(T.gross))} sales − ${pesoInt(r2(T.gross - T.paid))} TikTok deductions · ${T.sold} pcs`),
      kpi('Earned so far', pesoInt(r2(T.soFar)), 'Net profit on pieces already sold'),
      kpi('Total earnings', pesoInt(r2(T.total)), `Earned so far + ${pesoInt(r2(T.rest))} from ${T.left} items left`, 'info big'));
  }

  /* ---------- TikTok fee table ---------- */
  function renderFeeTable() {
    const prices = [...new Set(String(cfg.ft).split(/[^0-9.]+/).map(parseFloat).filter((v) => Number.isFinite(v) && v > 0))].sort((a, b) => a - b).slice(0, 40);
    const code = $('bcName').value, cap = n0($('bcCap').value);
    set('bfCapH', code ? `Profit / pc · ${code}` : 'Profit / pc');
    $('bfRows').replaceChildren(...(prices.length ? prices.map((p) => {
      const c = calc(p, settings(false, 0, cap));
      return el('tr', {}, el('td', {}, el('b', { text: pesoInt(p) })), td(peso(c.comm)), td(peso(c.svc)), td(peso(c.grow)), td(peso(c.txn)), td(peso(c.proc)),
        el('td', {}, el('b', { text: peso(c.fees) })), el('td', {}, el('b', { text: peso(c.payout) })), td(`${(c.fees / p * 100).toFixed(1)}%`), td(peso(c.profit), c.profit < 0 ? 'pinkText' : 'okText'));
    }) : [el('tr', {}, el('td', { colspan: '10', text: 'Type one or more prices, separated by commas.' }))]));
  }

  /* ---------- Single item calculator + payout slip + If you sell lower ---------- */
  const linked = () => bales.findIndex((b) => key(b.code) === key($('bcName').value));
  function syncFromBale() {
    const i = linked();
    if (i < 0) { set('bcLink', 'No bales yet. Tap Update from Google Sheet.'); return; }
    const b = bales[i];
    $('bcCap').value = n0(b.cap);
    $('bcStock').value = Math.max(0, n0(b.left));
    set('bcLink', `Capital per piece and stocks left for ${b.code} come from your workbook.`);
  }
  function render() {
    const pf = cfg.mode === 'pf';
    const s = settings(pf, n0(cfg.disc), n0($('bcCap').value));
    const stock = Math.max(0, Math.floor(n0($('bcStock').value)));
    const minProfit = n0(cfg.minprofit), price = n0(cfg.price), c = calc(price, s);
    const name = $('bcName').value.trim() || 'Item';
    set('bcOut', name);
    const pct = (v) => `${(v * 100).toLocaleString('en-PH', { maximumFractionDigits: 2 })}%`;
    $('bcDiscF').hidden = !pf;
    $('bcProcF').hidden = pf;
    set('bcModeNote', pf ? 'Paid direct to you, so no TikTok fees.' : 'Checked out on TikTok, so TikTok fees apply.');
    set('bcDedH', pf ? 'PF discount' : 'TikTok fees');
    const row = (k, v, cls = '', small = '') => el('div', { class: `slipRow ${cls}` }, el('span', {}, k, small ? el('small', { text: ` ${small}` }) : null), el('span', { text: v }));
    $('bcSlip').replaceChildren(...(pf ? [
      row('Selling price', peso(price)), row('PF discount', peso(-c.disc), 'minus'), row('TikTok fees', peso(0), '', 'paid direct'),
      row('You receive', peso(c.payout), 'sub'), row('Capital', peso(-s.capital), 'minus'), row('Profit per piece', peso(c.profit), `total ${c.profit < 0 ? 'neg' : 'pos'}`),
    ] : [
      row('Selling price', peso(price)),
      row('Commission', peso(-c.comm), 'minus', pct(s.comm)), row('Shipping service fee', peso(-c.svc), 'minus', pct(s.svc)),
      row('Seller growth fee', peso(-c.grow), 'minus', pct(s.grow)), row('Transaction fee', peso(-c.txn), 'minus', pct(s.txn)),
      row('Order processing fee', peso(-c.proc), 'minus', `${sym()}${s.procFee} per order`),
      row('TikTok payout', peso(c.payout), 'sub', `fees ${pct(price > 0 ? c.fees / price : 0)}`),
      row('Capital', peso(-s.capital), 'minus'), row('Profit per piece', peso(c.profit), `total ${c.profit < 0 ? 'neg' : 'pos'}`),
    ]));
    const be = lowestPrice(0, s), floor = lowestPrice(minProfit, s);
    const status = (profit) => (profit < 0 ? ['bad', 'Loss'] : profit < minProfit ? ['warn', 'Below your minimum'] : ['good', 'Earns']);
    const [cls, word] = status(c.profit);
    const msg = cls === 'bad' ? `You lose ${peso(-c.profit)} on each piece at ${pesoInt(price)}. Sell at ${pesoInt(be)} or more to break even.`
      : cls === 'warn' ? `You earn ${peso(c.profit)} per piece, under your ${sym()}${minProfit} minimum. Your floor is ${pesoInt(floor)}.`
        : `You keep ${pct(c.margin)} of the price as profit. You can go as low as ${pesoInt(floor)} and still make ${sym()}${minProfit}+ per piece.`;
    $('bcVerdict').className = `baleVerdict ${cls}`;
    $('bcVerdict').replaceChildren(el('b', { text: `${word}: ${peso(c.profit)} per piece` }), el('span', { text: msg }));
    const totalCap = r2(s.capital * stock), totalPay = r2(c.payout * stock), totalProfit = r2(c.profit * stock);
    const stat = (label, value, sub, vcls = '') => el('div', { class: 'dashTile' }, el('span', { class: 'dashLabel', text: label }), el('b', { class: vcls, text: value }), el('span', { class: 'dashSub', text: sub }));
    const stats = [
      stat('Break-even price', pesoInt(be), 'No profit, no loss'),
      stat(`Lowest price for ${sym()}${minProfit}`, pesoInt(floor), 'Your price floor'),
      stat(`Profit on ${stock} left`, pesoInt(totalProfit), `Payout ${pesoInt(totalPay)} − capital ${pesoInt(totalCap)}`, totalProfit < 0 ? 'pinkText' : 'okText'),
    ];
    const bi = linked(), b = bi >= 0 ? bales[bi] : null;
    if (b) {
      const earned = n0(b.earned), recv = r2(netOf(b)), grand = r2(earned + totalProfit);
      stats.push(
        stat('Received so far', pesoInt(recv), 'Paid sales after TikTok fees'),
        stat('Earned so far', pesoInt(earned), 'Current income on pieces sold', earned < 0 ? 'pinkText' : 'okText'),
        stat('Total bale profit', pesoInt(grand), `Earned ${pesoInt(earned)} ${totalProfit < 0 ? '−' : '+'} ${pesoInt(Math.abs(totalProfit))} on ${stock} left at ${pesoInt(price)}`, grand < 0 ? 'pinkText' : 'okText'));
    }
    $('bcStats').replaceChildren(...stats);
    // Price ladder
    const step = parseInt(cfg.step, 10) || 10;
    const prices = new Set();
    for (let p = price; p >= Math.max(be - step, 0) && prices.size < 40; p -= step) prices.add(r2(p));
    prices.add(be); if (floor !== be) prices.add(floor);
    set('bcLadSub', `${stock} pcs of ${name} at capital ${peso(s.capital)} each. Highlighted row is your current price.`);
    $('bcLadder').replaceChildren(...[...prices].filter((p) => p >= 0).sort((x, y) => y - x).map((p) => {
      const r = calc(p, s), [k, w] = status(r.profit);
      const tag = p === be ? ' · break-even' : p === floor ? ' · your floor' : '';
      return el('tr', { class: `${p === price ? 'baleCurrent' : ''} ${p === be || p === floor ? 'baleBe' : ''}` },
        el('td', {}, pesoInt(p), el('span', { class: 'dim tiny', text: tag })), td(peso(-r.fees)), td(peso(r.payout)),
        td(peso(r.profit), r.profit < 0 ? 'pinkText' : 'okText'), td(pct(r.margin)), td(pesoInt(r2(r.profit * stock)), r.profit < 0 ? 'pinkText' : 'okText'),
        el('td', {}, el('span', { class: `tag ${k === 'good' ? 'green' : k === 'warn' ? 'amber' : 'pink'}`, text: w })));
    }));
    renderFeeTable();
    renderBales();
  }

  /* ---------- Bale report: how one bale is selling ---------- */
  // The same OVERALL rows and the same math as My bales (PAID = YES only, income = sales − deductions − capital),
  // so the totals here match the My bales row of the bale.
  let allSales = [];
  let brMetric = 'pcs';
  const brNow = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  /** A day from OVERALL's DATE ("October 30", or a full date). No year: this year, or last year when it would be in the future. */
  function parseDay(text) {
    const t = String(text ?? '').trim();
    if (!t) return null;
    const today = brNow();
    let d = new Date(/\d{4}/.test(t) ? t : `${t}, ${today.getFullYear()}`);
    if (Number.isNaN(d.getTime())) return null;
    if (!/\d{4}/.test(t) && d - today > 7 * 864e5) d.setFullYear(d.getFullYear() - 1);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dayText = (d, year = false) => d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), weekday: year ? undefined : 'short' });
  const pct0 = (v) => `${Math.round(v * 100)}%`;
  /** Which bucket an unpaid row goes in. */
  const notPaidKind = (paid) => (paid === 'JJ' ? 'JJ' : paid === 'CANCELLED' ? 'Cancelled' : paid === 'RTS' ? 'Returned (RTS)' : paid === 'FREE' ? 'Free' : 'Unpaid');
  const titleCase = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

  function periodRange(p) {
    const today = brNow();
    if (p === 'month') return [new Date(today.getFullYear(), today.getMonth(), 1), null];
    if (p === 'last') return [new Date(today.getFullYear(), today.getMonth() - 1, 1), new Date(today.getFullYear(), today.getMonth(), 1)];
    if (p === '30' || p === '7') return [new Date(today - (Number(p) - 1) * 864e5), null];
    return [null, null];
  }

  function fillReportPicker() {
    const pick = $('brBale');
    const cur = pick.value || cfg.report || (selected.size === 1 ? [...selected][0] : '') || bales[0]?.code || '';
    pick.replaceChildren(...bales.map((b) => el('option', { value: b.code, text: b.code })));
    if (bales.some((b) => b.code === cur)) pick.value = cur;
    $('brPeriod').value = cfg.reportPeriod || 'all';
  }

  function renderReport() {
    const code = $('brBale').value;
    const b = bales.find((x) => x.code === code);
    const parts = ['brHero', 'brKpis', 'brChartWrap', 'brMid', 'brDaysWrap', 'brSalesWrap', 'brNote'];
    if (!b || !allSales.length) {
      for (const p of parts) $(p).hidden = true;
      $('brEmpty').hidden = false;
      $('brEmpty').textContent = !bales.length ? 'No bales yet. Tap Update from Google Sheet.' : 'Reading your daily tabs… If this stays, tap Update from Google Sheet.';
      return;
    }
    for (const p of parts) $(p).hidden = false;
    $('brEmpty').hidden = true;
    const cap = n0(b.pcs) > 0 ? baleCost(b) / n0(b.pcs) : n0(b.cap);
    // Every OVERALL row of this bale, with its day.
    const mine = allSales.filter((r) => baleFor(r.code, bales)?.code === b.code).map((r) => ({ ...r, day: parseDay(r.date) }));
    const paidAll = mine.filter((r) => r.paid === 'YES');
    const [from, to] = periodRange($('brPeriod').value);
    const inPeriod = (r) => (!from || (r.day && r.day >= from)) && (!to || (r.day && r.day < to));
    const rows = mine.filter(inPeriod), paid = rows.filter((r) => r.paid === 'YES');
    const sum = (list, f) => list.reduce((a, r) => a + f(r), 0);
    const gross = (r) => r.qty * r.amount, net = (r) => r.qty * r.amount - r.deduction, inc = (r) => net(r) - cap * r.qty;

    // Hero: the bale over all time.
    const soldAll = sum(paidAll, (r) => r.qty), cost = baleCost(b), netAll = sum(paidAll, net), rec = cost > 0 ? netAll / cost : 0;
    const days = paidAll.map((r) => r.day).filter(Boolean).sort((x, y) => x - y);
    const first = days[0], last = days[days.length - 1];
    const liveDays = new Set(days.map(dayKey)).size;
    const pcs = Math.max(n0(b.pcs), soldAll);
    const heroStat = (label, value) => el('div', { class: 'brHeroStat' }, el('span', { text: label }), el('b', { text: value }));
    $('brHero').replaceChildren(
      el('div', { class: 'brHeroMain' },
        el('div', { class: 'row wrap' }, el('b', { class: 'brCode', text: b.code }),
          el('span', { class: `tag ${rec >= 1 ? 'green' : 'amber'}`, text: rec >= 1 ? 'Capital recovered' : 'Still recovering' })),
        el('span', { class: 'dim tiny', text: first ? `On sale ${dayText(first, true)} to ${dayText(last, true)} · ${plural(liveDays, 'live day')} with sales` : 'No paid sales yet' }),
        el('div', { class: 'brMeters' },
          el('div', {}, el('div', { class: 'row between' }, el('span', { class: 'dim tiny', text: 'Sold' }), el('b', { class: 'tiny', text: `${soldAll} of ${pcs} pcs · ${pct0(pcs ? soldAll / pcs : 0)}` })),
            el('span', { class: 'baleBar' }, el('i', { class: 'cyanBar', style: `width:${Math.min(100, pcs ? soldAll / pcs * 100 : 0)}%` }))),
          el('div', {}, el('div', { class: 'row between' }, el('span', { class: 'dim tiny', text: 'Capital recovered' }), el('b', { class: 'tiny', text: `${pesoInt(r2(netAll))} of ${pesoInt(r2(cost))} · ${pct0(Math.min(1, rec))}` })),
            el('span', { class: 'baleBar' }, el('i', { class: rec >= 1 ? '' : 'part', style: `width:${Math.max(0, Math.min(100, rec * 100))}%` }))))),
      el('div', { class: 'brHeroSide' },
        heroStat('Pieces left', String(Math.max(0, pcs - soldAll))),
        heroStat('Capital / pc', peso(r2(cap))),
        heroStat('Avg sold / live day', liveDays ? `${(soldAll / liveDays).toFixed(1)} pcs` : '—'),
        heroStat('Bale capital', pesoInt(r2(cost)))));

    // KPIs for the period picked.
    const pSold = sum(paid, (r) => r.qty), pGross = sum(paid, gross), pDed = sum(paid, (r) => r.deduction), pNet = pGross - pDed, pCap = cap * pSold, pInc = pNet - pCap;
    const kpi = (label, value, sub, cls = '', vcls = '') => el('div', { class: `dashTile ${cls}` }, el('span', { class: 'dashLabel', text: label }), el('b', { class: vcls, text: value }), el('span', { class: 'dashSub', text: sub }));
    $('brKpis').replaceChildren(
      kpi('Pieces sold', `${pSold} pcs`, `${plural(paid.length, 'paid order')}${pcs ? ` · ${pct0(pSold / pcs)} of the bale` : ''}`),
      kpi('Sales', pesoInt(r2(pGross)), pSold ? `Average ${peso(r2(pGross / pSold))} per piece` : 'No sales in this period'),
      kpi('TikTok deductions', pesoInt(r2(-pDed)), pGross ? `${(pDed / pGross * 100).toFixed(1)}% of sales · fees and PF discounts` : '—', '', pDed > 0 ? 'pinkText' : ''),
      kpi('Received', pesoInt(r2(pNet)), 'Sales − deductions'),
      kpi('Capital of pieces sold', pesoInt(r2(pCap)), `${pSold} pcs × ${peso(r2(cap))}`),
      kpi('Income', pesoInt(r2(pInc)), pGross ? `${(pInc / pGross * 100).toFixed(1)}% of sales · ${pSold ? peso(r2(pInc / pSold)) : '—'} per piece` : 'Received − capital', `${pInc < 0 ? 'bad' : 'good'} big`));

    // Per live day.
    const byDay = new Map();
    for (const r of paid) {
      if (!r.day) continue;
      const k = dayKey(r.day);
      const g = byDay.get(k) || { day: r.day, pcs: 0, gross: 0, ded: 0, orders: 0 };
      g.pcs += r.qty; g.gross += gross(r); g.ded += r.deduction; g.orders++;
      byDay.set(k, g);
    }
    const dayList = [...byDay.values()].sort((x, y) => x.day - y.day);
    // Recovered so far at the end of each day (all time, not only the period).
    let run = sum(paidAll.filter((r) => r.day && dayList[0] && r.day < dayList[0].day), net);
    for (const g of dayList) { run += g.gross - g.ded; g.rec = cost > 0 ? run / cost : 0; g.inc = g.gross - g.ded - cap * g.pcs; }
    drawChart(dayList);
    const best = dayList.reduce((m, g) => (!m || g.pcs > m.pcs ? g : m), null);
    set('brChartSub', dayList.length ? `${plural(dayList.length, 'live day')} · best day ${dayText(best.day)} with ${best.pcs} pcs (${pesoInt(r2(best.gross))})` : 'No paid sales in this period.');
    $('brDays').replaceChildren(...[...dayList].reverse().map((g) => el('tr', {},
      el('td', {}, el('b', { text: dayText(g.day) })), td(String(g.pcs)), td(String(g.orders)), td(pesoInt(r2(g.gross))), td(pesoInt(r2(-g.ded)), g.ded > 0 ? 'pinkText' : ''),
      td(pesoInt(r2(g.gross - g.ded))), td(pesoInt(r2(g.inc)), g.inc < 0 ? 'pinkText' : 'okText'),
      el('td', {}, `${Math.min(100, Math.round(g.rec * 100))}%`, el('span', { class: 'baleBar' }, el('i', { class: g.rec >= 1 ? '' : 'part', style: `width:${Math.max(0, Math.min(100, g.rec * 100))}%` }))))));
    $('brDaysFoot').replaceChildren(el('tr', {}, el('td', {}, el('b', { text: 'Total' })), td(String(pSold)), td(String(paid.length)), td(pesoInt(r2(pGross))), td(pesoInt(r2(-pDed))), td(pesoInt(r2(pNet))), td(pesoInt(r2(pInc))), td('')));

    // Price points, payment and source, buyers.
    const group = (list, keyOf) => {
      const m = new Map();
      for (const r of list) { const k = keyOf(r); const g = m.get(k) || { k, pcs: 0, gross: 0, orders: 0 }; g.pcs += r.qty; g.gross += gross(r); g.orders++; m.set(k, g); }
      return [...m.values()];
    };
    const share = (v, total) => el('td', { class: 'brShare' }, el('span', { text: pct0(total ? v / total : 0) }), el('span', { class: 'baleBar' }, el('i', { class: 'cyanBar', style: `width:${total ? v / total * 100 : 0}%` })));
    const prices = group(paid, (r) => r.amount).sort((x, y) => y.pcs - x.pcs || y.k - x.k);
    $('brPrices').replaceChildren(...(prices.length ? prices.map((g) => el('tr', {}, el('td', {}, el('b', { text: pesoInt(g.k) })), td(String(g.pcs)), td(pesoInt(r2(g.gross))), share(g.pcs, pSold)))
      : [el('tr', {}, el('td', { colspan: '4', class: 'dim', text: 'No paid sales in this period.' }))]));
    const mops = group(paid, (r) => r.mop || 'Not set').sort((x, y) => y.pcs - x.pcs);
    $('brMop').replaceChildren(...mops.map((g) => el('tr', {}, el('td', {}, el('b', { text: g.k })), td(String(g.pcs)), td(pesoInt(r2(g.gross))), share(g.pcs, pSold))));
    const srcs = group(paid, (r) => titleCase(r.source) || 'Not set').sort((x, y) => y.pcs - x.pcs);
    $('brSrc').replaceChildren(...srcs.map((g) => el('tr', {}, el('td', {}, el('b', { text: g.k })), td(String(g.pcs)), td(pesoInt(r2(g.gross))), share(g.pcs, pSold))));
    const buyers = group(paid, (r) => r.user || r.buyer || '—').sort((x, y) => y.pcs - x.pcs || y.gross - x.gross).slice(0, 10);
    $('brBuyers').replaceChildren(...(buyers.length ? buyers.map((g, i) => el('tr', {}, el('td', {}, el('span', { class: 'dim', text: `${i + 1}. ` }), el('b', { text: g.k.startsWith('@') || g.k === '—' ? g.k : `@${g.k}` })), td(String(g.pcs)), td(pesoInt(r2(g.gross)))))
      : [el('tr', {}, el('td', { colspan: '3', class: 'dim', text: 'No paid sales in this period.' }))]));
    // Rows not counted.
    const notPaid = group(rows.filter((r) => r.paid !== 'YES'), (r) => notPaidKind(r.paid)).sort((x, y) => y.pcs - x.pcs);
    set('brNotPaid', notPaid.length ? `Not counted in this period: ${notPaid.map((g) => `${g.pcs} ${g.k}`).join(' · ')} pcs` : 'Every order of this bale in this period is paid.');

    // Every sale.
    const q = $('brSearch').value.trim().toLowerCase();
    const list = rows.filter((r) => !q || [r.buyer, r.user, r.order, r.mop, r.date, String(r.amount)].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((x, y) => (y.day || 0) - (x.day || 0));
    $('brSales').replaceChildren(...(list.length ? list.slice(0, 500).map((r) => {
      const ok = r.paid === 'YES';
      return el('tr', { class: ok ? '' : 'brNotPaid' },
        td(r.day ? dayText(r.day) : r.date), el('td', {}, el('b', { text: r.buyer || '—' }), el('span', { class: 'sub', text: r.user ? `@${r.user.replace(/^@/, '')}` : '' })),
        td(r.order && /^\d{6,}$/.test(r.order) ? r.order : r.order || '—', 'mono'), td(String(r.qty)), td(pesoInt(r2(gross(r)))), td(r.deduction ? pesoInt(r2(-r.deduction)) : '—', r.deduction ? 'pinkText' : ''),
        td(ok ? pesoInt(r2(inc(r))) : '—', ok ? (inc(r) < 0 ? 'pinkText' : 'okText') : 'dim'), td(r.mop || '—'),
        el('td', {}, el('span', { class: `tag ${ok ? 'green' : r.paid === 'JJ' || r.paid === 'CANCELLED' || r.paid === 'RTS' ? 'pink' : 'amber'}`, text: ok ? 'Paid' : notPaidKind(r.paid) })));
    }) : [el('tr', {}, el('td', { colspan: '9', class: 'dim', text: q ? 'No sale matches that search.' : 'No orders in this period.' }))]));
    set('brSalesSub', `${plural(list.length, 'order')}${list.length > 500 ? ' · showing the newest 500' : ''} · newest first`);
  }

  /** Bars per live day: pieces or sales, with a tooltip on each bar. */
  function drawChart(dayList) {
    const box = $('brChart');
    const val = (g) => (brMetric === 'pcs' ? g.pcs : g.gross);
    const fmt = (v) => (brMetric === 'pcs' ? `${v} pcs` : pesoInt(r2(v)));
    if (!dayList.length) { box.replaceChildren(el('div', { class: 'dim tiny brChartEmpty', text: 'No paid sales in this period.' })); return; }
    const max = Math.max(...dayList.map(val)) || 1;
    // A round step for the 4 grid lines (1, 2, 2.5 or 5 × 10^n; whole pieces only), so every label is a round number.
    const steps = [];
    for (let e = 0; e < 9; e++) for (const m of e ? [1, 2, 2.5, 5] : [1, 2, 5]) steps.push(m * 10 ** e);
    const top = steps.find((s) => s * 4 >= max) * 4;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => top * f);
    const grid = el('div', { class: 'brGrid' }, ...ticks.reverse().map((t) => el('div', { class: 'brTick' }, el('span', { text: brMetric === 'pcs' ? String(Math.round(t)) : t >= 1000 ? `${sym()}${(t / 1000).toLocaleString('en-PH', { maximumFractionDigits: 1 })}k` : `${sym()}${Math.round(t)}` }))));
    const tip = el('div', { class: 'brTip', hidden: '' });
    const bars = el('div', { class: 'brBars' }, ...dayList.map((g) => {
      const bar = el('div', { class: 'brBarCol', tabindex: '0', 'aria-label': `${dayText(g.day)}: ${g.pcs} pcs, ${pesoInt(r2(g.gross))}` },
        el('div', { class: 'brBar', style: `height:${val(g) / top * 100}%` }),
        el('span', { class: 'brBarLbl', text: g.day.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) }));
      const show = () => {
        tip.replaceChildren(el('b', { text: dayText(g.day, true) }), el('span', { text: `${g.pcs} pcs · ${plural(g.orders, 'order')}` }),
          el('span', { text: `Sales ${pesoInt(r2(g.gross))}` }), el('span', { text: `Income ${pesoInt(r2(g.inc))}` }));
        tip.hidden = false;
        const r = bar.getBoundingClientRect(), p = box.getBoundingClientRect();
        tip.style.left = `${Math.min(p.width - 170, Math.max(0, r.left - p.left + r.width / 2 - 80))}px`;
      };
      bar.addEventListener('mouseenter', show); bar.addEventListener('focus', show);
      bar.addEventListener('mouseleave', () => { tip.hidden = true; }); bar.addEventListener('blur', () => { tip.hidden = true; });
      return bar;
    }));
    // Label every bar when they fit, otherwise about 12 of them.
    const fit = Math.max(4, Math.floor(((box.clientWidth || 800) - 40) / 48));
    const every = Math.max(1, Math.ceil(dayList.length / fit));
    [...bars.children].forEach((c, i) => { if (i % every && i !== dayList.length - 1) c.querySelector('.brBarLbl').classList.add('brHide'); });
    box.replaceChildren(grid, bars, tip);
    box.title = `Highest: ${fmt(max)}`;
  }

  $('brBale').addEventListener('change', () => { cfg.report = $('brBale').value; saveSettings(); renderReport(); });
  $('brPeriod').addEventListener('change', () => { cfg.reportPeriod = $('brPeriod').value; saveSettings(); renderReport(); });
  $('brSearch').addEventListener('input', renderReport);
  for (const btn of $$('[data-brmetric]')) btn.addEventListener('click', () => {
    brMetric = btn.dataset.brmetric;
    for (const x of $$('[data-brmetric]')) x.classList.toggle('active', x === btn);
    renderReport();
  });

  /* ---------- window and inputs ---------- */
  const inputs = { blPrice: 'allprice', blMode: 'bmode', blDisc: 'bdisc', blPct: 'bpct', bfPrices: 'ft', bcMode: 'mode', bcDisc: 'disc', bcPrice: 'price', bcMin: 'minprofit', bcStep: 'step', blGsLink: 'workbook' };
  function fill() {
    for (const [id, k] of Object.entries(inputs)) $(id).value = cfg[k];
    for (const k of Object.keys(DEFAULT_RATES)) $(`bfR-${k}`).value = cfg.rates[k];
    set('bcProcFee', `${sym()}${n0(cfg.rates.proc)} per order`);
  }
  for (const [id, k] of Object.entries(inputs)) {
    $(id).addEventListener('input', () => {
      cfg[k] = ['bmode', 'mode', 'ft', 'workbook'].includes(k) ? $(id).value : n0($(id).value);
      saveSettings();
      if (k !== 'workbook') render();
    });
  }
  for (const k of Object.keys(DEFAULT_RATES)) $(`bfR-${k}`).addEventListener('input', () => { cfg.rates[k] = n0($(`bfR-${k}`).value); saveSettings(); fill(); render(); });
  $('bfReset').addEventListener('click', () => { cfg.rates = { ...DEFAULT_RATES }; saveSettings(); fill(); render(); });
  $('bcName').addEventListener('change', () => { cfg.name = $('bcName').value; saveSettings(); syncFromBale(); render(); });
  $('blSel').addEventListener('change', (e) => { const v = e.target.value; selected = v ? new Set([v]) : new Set(); drawChips(); renderBales(); });
  $('blChips').addEventListener('click', (e) => {
    const t = e.target.closest('button[data-chip]');
    if (!t) return;
    const k = t.dataset.chip;
    if (k === 'all') selected.clear();
    else if (k === 'b') { const c = t.dataset.code; selected.has(c) ? selected.delete(c) : selected.add(c); if (selected.size === bales.length) selected.clear(); }
    else {
      const want = bales.filter((b) => (k === 'open' ? recOf(b) < 1 : recOf(b) >= 1)).map((b) => b.code);
      const already = want.length === selected.size && want.every((c) => selected.has(c));
      selected = already ? new Set() : new Set(want);
      if (!want.length || want.length === bales.length) selected.clear();
    }
    drawChips(); renderBales();
  });
  const openInCalc = (e) => {
    const i = e.target.dataset?.use;
    if (i === undefined) return;
    $('bcName').value = bales[Number(i)].code;
    cfg.name = $('bcName').value;
    cfg.price = n0(cfg.allprice);
    $('bcPrice').value = cfg.price;
    saveSettings(); syncFromBale(); render();
    setTab('calc');
  };
  $('blRows').addEventListener('click', openInCalc);
  const openReport = (e) => {
    const code = e.target.dataset?.report;
    if (!code) return;
    cfg.report = code;
    $('brBale').value = code;
    setTab('report');
  };
  $('blRows').addEventListener('click', openReport);
  $('blDoneRows').addEventListener('click', openReport);
  $('blDoneRows').addEventListener('click', openInCalc);
  // Tabs: My bales · Calculator · TikTok fee table · Bale list (the last one picked is opened next time).
  function setTab(tab) {
    if (![...$$('[data-baletab]')].some((b) => b.dataset.baletab === tab)) tab = 'dash';
    cfg.tab = tab;
    saveSettings();
    for (const b of $$('[data-baletab]')) b.classList.toggle('active', b.dataset.baletab === tab);
    for (const pane of $$('[data-balepane]')) pane.hidden = pane.dataset.balepane !== tab;
    $('baleModal').querySelector('.sheetBody').scrollTop = 0;
    if (tab === 'report') { fillReportPicker(); renderReport(); }
  }
  for (const b of $$('[data-baletab]')) b.addEventListener('click', () => setTab(b.dataset.baletab));
  $('blEdit').addEventListener('click', (e) => {
    const i = e.target.dataset?.del;
    if (i === undefined) return;
    const code = bales[Number(i)].code;
    if (!confirm(`Remove ${code} from your bales in this app? It stays out until you tap Reset bale list. The workbook is not changed.`)) return;
    S.baleRemoved = [...(S.baleRemoved || []), code];
    S.baleList = S.baleList.filter((b) => b.code !== code);
    bales = bales.filter((b) => b.code !== code);
    saveSettings(); buildBales(); syncFromBale(); render();
  });
  $('blResetList').addEventListener('click', () => {
    if (!confirm('Put back every bale marked ADDED in BALE SETTINGS, including ones you removed in this app?')) return;
    S.baleRemoved = [];
    S.baleList = DEFAULT_LIST.map((b) => ({ ...b }));
    bales = S.baleList.map((b) => ({ ...b, ...(S.baleFigures?.[b.code] || {}) }));
    saveSettings(); buildBales(); syncFromBale(); render();
    update();
  });
  $('blGsBtn').addEventListener('click', () => { if (!loading) update(); });
  $('baleBtn').addEventListener('click', () => {
    $('baleModal').hidden = false;
    setTab(cfg.tab || 'dash');
    fill();
    buildBales();
    if (cfg.name && bales.some((b) => b.code === cfg.name)) $('bcName').value = cfg.name;
    syncFromBale();
    render();
    drawIcons();
    if (S.baleUpdated) set('blGsNote', `Last updated ${new Date(S.baleUpdated).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Updating now…`, 'dim tiny');
    update(); // the latest paid sales each time the window opens
  });
})();
