/* ---------- Live Stats box and Trends page ----------
 * Live Stats: the live now (time running, viewers now and the most so far, comments, miner comments, pins, joins,
 * likes), from the laptop app's live activity log. Updated every 5 seconds; the timer ticks every second.
 * Trends: every logged live (lives restarted within 15 minutes count as one), the best hours and days for viewers
 * and miners, and a minute-by-minute chart of one live. Only counts are logged, never names or comment text.
 */
(function () {
  const byId = (id) => document.getElementById(id);
  const RESUME_MS = 15 * 60000;
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const num = (n) => Number(n || 0).toLocaleString('en-PH');
  const icons = () => { try { if (typeof drawIcons === 'function') drawIcons(); else window.lucide?.createIcons(); } catch { /* icons are optional */ } };
  const make = (tag, props = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k === 'style') node.style.cssText = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) node.append(kid);
    return node;
  };
  const clock = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };
  const length = (min) => {
    const m = Math.max(0, Math.round(min));
    return m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`;
  };
  const time = (d) => d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  const date = (d) => d.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const hourName = (h) => `${h % 12 || 12}${h < 12 ? 'AM' : 'PM'}`;
  const hourRange = (h) => `${hourName(h)}–${hourName((h + 1) % 24)}`;

  /* ---------- Live Stats box ---------- */
  const NOW = { data: null, at: 0, timer: null, tick: null };
  function renderStats() {
    const box = byId('liveStats');
    if (!box) return;
    const d = NOW.data;
    if (!d || !d.started) { box.hidden = true; return; }
    box.hidden = false;
    const running = Boolean(d.live);
    const elapsed = (running ? Date.now() : d.ended || Date.now()) - d.started;
    const stat = (icon, value, label, cls = '') => make('span', { class: `lsStat ${cls}`, title: label },
      make('span', { class: 'lsIcon', text: icon }), make('b', { text: value }), make('span', { class: 'lsLabel', text: label }));
    box.classList.toggle('off', !running);
    box.replaceChildren(
      make('span', { class: `lsLive ${running ? 'on' : ''}` }, make('span', { class: 'lsDot' }), running ? 'LIVE' : 'LAST LIVE'),
      stat('⏱', clock(elapsed), running ? 'live time' : 'long', 'time'),
      stat('👁', num(running ? d.viewers : d.peak), running ? `viewers now · most ${num(d.peak)}` : 'most viewers'),
      stat('💬', num(d.chats), 'comments'),
      stat('🔥', num(d.miners), 'miner comments'),
      stat('📌', num(d.pins), 'pins'),
      stat('👋', num(d.joins), 'joined'),
      stat('❤', num(Math.max(d.likesTotal || 0, d.likes || 0)), 'likes'),
    );
  }
  async function loadStats() {
    try {
      const res = await fetch('/api/live-now', { cache: 'no-store' });
      if (!res.ok) return;
      NOW.data = await res.json();
      // The laptop clock and this page's clock are the same machine, but keep the offset in case they differ.
      NOW.at = Date.now();
      NOW.data.started = Number(NOW.data.started) || 0;
      if (NOW.data.started) NOW.data.started += NOW.at - NOW.data.now;
      if (NOW.data.ended) NOW.data.ended += NOW.at - NOW.data.now;
      NOW.data.now = NOW.at;
      renderStats();
    } catch { /* the app is restarting */ }
  }
  function startStats() {
    loadStats();
    clearInterval(NOW.timer);
    clearInterval(NOW.tick);
    NOW.timer = setInterval(loadStats, 5000);
    NOW.tick = setInterval(() => { if (NOW.data?.live) renderStats(); }, 1000);
  }

  /* ---------- Trends ---------- */
  const T = { sessions: [], pick: -1, timer: null, loading: false, error: '' };

  /** Lives from the log files, with lives restarted within 15 minutes joined into one. */
  function buildSessions(lives) {
    const parts = [];
    for (const live of lives) {
      const lines = live.lines || [];
      const startLine = lines.find((l) => l.type === 'start');
      const minutes = lines.filter((l) => l.type === 'minute' && l.at).map((l) => ({ ...l, t: new Date(`${l.at}:00Z`) }))
        .filter((m) => !Number.isNaN(m.t.getTime()));
      if (!startLine && !minutes.length) continue;
      const start = startLine ? new Date(startLine.at) : minutes[0].t;
      const endLine = lines.find((l) => l.type === 'end');
      const lastMinute = minutes.length ? new Date(minutes[minutes.length - 1].t.getTime() + 60000) : start;
      const end = endLine ? new Date(endLine.at) : lastMinute;
      parts.push({ start, end, open: !endLine, account: startLine?.account || '', minutes, files: [live.file] });
    }
    parts.sort((a, b) => a.start - b.start);
    const sessions = [];
    for (const p of parts) {
      const last = sessions[sessions.length - 1];
      if (last && p.start - last.end <= RESUME_MS && p.account === last.account) {
        last.end = p.end > last.end ? p.end : last.end;
        last.open = p.open;
        last.minutes.push(...p.minutes);
        last.files.push(...p.files);
      } else sessions.push({ ...p, minutes: [...p.minutes] });
    }
    for (const s of sessions) {
      // The same minute can be in two files when a live restarted in that minute: keep one, added together.
      const map = new Map();
      for (const m of s.minutes) {
        const key = m.t.getTime();
        const had = map.get(key);
        if (!had) map.set(key, { ...m });
        else {
          had.viewers = Math.max(had.viewers || 0, m.viewers || 0);
          for (const f of ['chats', 'miners', 'joins', 'likes', 'pins']) had[f] = (had[f] || 0) + (m[f] || 0);
        }
      }
      s.minutes = [...map.values()].sort((a, b) => a.t - b.t);
      const sum = (f) => s.minutes.reduce((n, m) => n + (Number(m[f]) || 0), 0);
      const seen = s.minutes.filter((m) => m.viewers > 0);
      s.length = (s.end - s.start) / 60000;
      s.peak = seen.reduce((n, m) => Math.max(n, m.viewers), 0);
      s.peakAt = seen.find((m) => m.viewers === s.peak)?.t || null;
      s.avg = seen.length ? seen.reduce((n, m) => n + m.viewers, 0) / seen.length : 0;
      for (const f of ['chats', 'miners', 'joins', 'likes', 'pins']) s[f] = sum(f);
      const bestMiners = s.minutes.reduce((best, m) => (m.miners > (best?.miners || 0) ? m : best), null);
      s.minerPeakAt = bestMiners?.t || null;
    }
    return sessions;
  }

  /** For each hour of the day (or day of the week): average viewers, and miner comments and pins per hour live. */
  function groupBy(keyOf, sessions) {
    const map = new Map();
    for (const s of sessions) {
      for (const m of s.minutes) {
        const key = keyOf(m.t);
        const g = map.get(key) || { key, minutes: 0, viewerSum: 0, viewerMinutes: 0, miners: 0, chats: 0, pins: 0, lives: new Set() };
        g.minutes += 1;
        if (m.viewers > 0) { g.viewerSum += m.viewers; g.viewerMinutes += 1; }
        g.miners += m.miners || 0;
        g.chats += m.chats || 0;
        g.pins += m.pins || 0;
        g.lives.add(s);
        map.set(key, g);
      }
    }
    return [...map.values()].map((g) => ({
      ...g,
      lives: g.lives.size,
      avgViewers: g.viewerMinutes ? g.viewerSum / g.viewerMinutes : 0,
      minersPerHour: g.minutes ? (g.miners / g.minutes) * 60 : 0,
      pinsPerHour: g.minutes ? (g.pins / g.minutes) * 60 : 0,
    })).sort((a, b) => a.key - b.key);
  }

  const tile = (label, value, sub, cls = '') => make('div', { class: `dashTile ${cls}` },
    make('span', { class: 'dashLabel', text: label }), make('b', { text: value }), sub ? make('span', { class: 'dashSub', text: sub }) : null);

  function bars(groups, nameOf, field, fmt, cls) {
    const max = Math.max(1, ...groups.map((g) => g[field]));
    const best = groups.reduce((b, g) => (g[field] > (b?.[field] ?? -1) ? g : b), null);
    if (!groups.length) return make('p', { class: 'dim tiny', text: 'No lives logged yet.' });
    return make('div', { class: 'trBars' }, groups.map((g) => make('div', { class: `trBar ${g === best && g[field] > 0 ? 'best' : ''}` },
      make('span', { class: 'trBarName', text: nameOf(g.key) }),
      make('span', { class: 'trBarTrack' }, make('span', { class: `trBarFill ${cls}`, style: `width:${Math.max(2, (g[field] / max) * 100)}%` })),
      make('b', { class: 'trBarValue', text: fmt(g[field]) }),
      make('span', { class: 'trBarSub', text: `${length(g.minutes)} live · ${g.lives} live${g.lives === 1 ? '' : 's'}` }))));
  }

  /** Viewers per minute (line) and miner comments per minute (bars) for one live. */
  function chart(s) {
    const W = 900; const H = 220; const L = 38; const R = 38; const TOP = 12; const B = 28;
    const ms = s.minutes;
    if (ms.length < 2) return make('p', { class: 'dim tiny', text: 'Not enough minutes logged for a chart yet.' });
    const t0 = ms[0].t.getTime(); const t1 = ms[ms.length - 1].t.getTime() || t0 + 60000;
    const span = Math.max(60000, t1 - t0);
    const x = (t) => L + ((t - t0) / span) * (W - L - R);
    const up4 = (n) => Math.max(4, Math.ceil(n / 4) * 4); // Round axis tops so the 4 grid steps are whole numbers.
    const vMax = up4(Math.max(...ms.map((m) => m.viewers || 0)));
    const mMax = up4(Math.max(...ms.map((m) => m.miners || 0)));
    const yv = (v) => TOP + (1 - v / vMax) * (H - TOP - B);
    const ym = (v) => TOP + (1 - v / mMax) * (H - TOP - B);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = (tag, attrs = {}, text) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'trChart', role: 'img', 'aria-label': 'Viewers and miner comments per minute' });
    for (let i = 0; i <= 4; i++) {
      const v = (vMax / 4) * i;
      root.append(svg('line', { x1: L, x2: W - R, y1: yv(v), y2: yv(v), class: 'grid' }));
      root.append(svg('text', { x: L - 6, y: yv(v) + 4, 'text-anchor': 'end', class: 'axis cyanAxis' }, String(Math.round(v))));
      root.append(svg('text', { x: W - R + 6, y: ym((mMax / 4) * i) + 4, class: 'axis pinkAxis' }, String(Math.round((mMax / 4) * i))));
    }
    const bw = Math.max(1.5, ((W - L - R) / Math.max(1, span / 60000)) * 0.7);
    for (const m of ms) if (m.miners > 0) root.append(svg('rect', { x: x(m.t.getTime()) - bw / 2, y: ym(m.miners), width: bw, height: H - B - ym(m.miners), class: 'minerBar' }, null));
    const pts = ms.map((m) => `${x(m.t.getTime()).toFixed(1)},${yv(m.viewers || 0).toFixed(1)}`).join(' ');
    root.append(svg('polyline', { points: pts, class: 'viewLine' }));
    const ticks = Math.min(8, ms.length);
    for (let i = 0; i < ticks; i++) {
      const t = t0 + (span / Math.max(1, ticks - 1)) * i;
      root.append(svg('text', { x: x(t), y: H - 8, 'text-anchor': 'middle', class: 'axis' }, time(new Date(t))));
    }
    for (const m of ms) {
      const hit = svg('rect', { x: x(m.t.getTime()) - 4, y: TOP, width: 8, height: H - TOP - B, class: 'hit' });
      hit.append(svg('title', {}, `${time(m.t)} · ${m.viewers || 0} viewers · ${m.miners || 0} miner comments · ${m.chats || 0} comments · ${m.pins || 0} pins`));
      root.append(hit);
    }
    return make('div', { class: 'trChartWrap' }, root,
      make('div', { class: 'row wrap trLegend' }, make('span', { class: 'lg cyanText', text: '━ Viewers (left)' }), make('span', { class: 'lg pinkText', text: '▮ Miner comments per minute (right)' }), make('span', { class: 'dim tiny', text: 'Hover over the chart for each minute.' })));
  }

  function renderTrends() {
    const body = byId('trendBody');
    if (!body) return;
    const status = byId('trendStatus');
    if (status) status.textContent = T.loading ? 'Loading…' : T.error;
    const S = T.sessions;
    if (!S.length) {
      body.replaceChildren(make('p', { class: 'dim', text: T.loading ? 'Loading…' : 'No lives logged yet. Every TikTok live is logged by itself while the app is connected to it; the trends fill in after a few lives.' }));
      return;
    }
    if (T.pick < 0 || T.pick >= S.length) T.pick = S.length - 1;
    const totalMin = S.reduce((n, s) => n + s.length, 0);
    const top = S.reduce((b, s) => (s.peak > (b?.peak ?? -1) ? s : b), null);
    const topMiners = S.reduce((b, s) => (s.miners > (b?.miners ?? -1) ? s : b), null);
    const hours = groupBy((t) => t.getHours(), S);
    const days = groupBy((t) => t.getDay(), S);
    const bestHourV = hours.reduce((b, g) => (g.avgViewers > (b?.avgViewers ?? -1) ? g : b), null);
    const bestHourM = hours.reduce((b, g) => (g.minersPerHour > (b?.minersPerHour ?? -1) ? g : b), null);
    const bestDay = days.reduce((b, g) => (g.minersPerHour > (b?.minersPerHour ?? -1) ? g : b), null);
    const sel = S[T.pick];

    const tiles = make('div', { class: 'dashGrid' },
      tile('Lives logged', num(S.length), `since ${date(S[0].start)}`, 'info'),
      tile('Total time live', length(totalMin), `average ${length(totalMin / S.length)} per live`),
      tile('Most viewers', num(top?.peak), top?.peakAt ? `${date(top.peakAt)}, ${time(top.peakAt)}` : '', 'good'),
      tile('Most miner comments', num(topMiners?.miners), topMiners ? date(topMiners.start) : '', 'good'),
      tile('Best hour for viewers', bestHourV && bestHourV.avgViewers > 0 ? hourRange(bestHourV.key) : '—', bestHourV ? `${bestHourV.avgViewers.toFixed(1)} viewers on average` : '', 'info'),
      tile('Best hour for miners', bestHourM && bestHourM.minersPerHour > 0 ? hourRange(bestHourM.key) : '—', bestHourM ? `${bestHourM.minersPerHour.toFixed(1)} miner comments per hour live` : '', 'warn'),
      tile('Best day for miners', bestDay && bestDay.minersPerHour > 0 ? DAYS[bestDay.key] : '—', bestDay ? `${bestDay.minersPerHour.toFixed(1)} miner comments per hour live` : '', 'warn'),
    );

    const rows = S.map((s, i) => make('tr', { class: i === T.pick ? 'sel' : '', onclick: () => { T.pick = i; renderTrends(); }, title: 'Show this live in the chart' },
      make('td', { text: date(s.start) }),
      make('td', { text: `${time(s.start)} – ${s.open ? 'now' : time(s.end)}` }),
      make('td', { text: length(s.length) }),
      make('td', { text: num(s.peak) }),
      make('td', { text: s.avg ? s.avg.toFixed(1) : '0' }),
      make('td', { text: num(s.chats) }),
      make('td', { text: num(s.miners) }),
      make('td', { text: num(s.pins) }),
      make('td', { text: num(s.joins) }),
      make('td', { text: num(s.likes) }),
    )).reverse();

    body.replaceChildren(
      tiles,
      make('div', { class: 'vstack' },
        make('h3', { text: `LIVE ${date(sel.start).toUpperCase()}, ${time(sel.start)} – ${sel.open ? 'NOW' : time(sel.end)} · ${length(sel.length)}` }),
        make('div', { class: 'row wrap trChips' },
          make('span', { class: 'tag cyan', text: `Most viewers ${num(sel.peak)}${sel.peakAt ? ` at ${time(sel.peakAt)}` : ''}` }),
          make('span', { class: 'tag', text: `Average ${sel.avg.toFixed(1)} viewers` }),
          make('span', { class: 'tag', text: `${num(sel.miners)} miner comments${sel.minerPeakAt ? `, busiest at ${time(sel.minerPeakAt)}` : ''}` }),
          make('span', { class: 'tag', text: `${num(sel.pins)} pins · ${num(sel.chats)} comments · ${num(sel.joins)} joined · ${num(sel.likes)} likes` })),
        chart(sel)),
      make('div', { class: 'twoCol' },
        make('div', { class: 'vstack' }, make('h3', { text: 'AVERAGE VIEWERS BY HOUR' }), bars(hours, hourRange, 'avgViewers', (v) => v.toFixed(1), 'cyan')),
        make('div', { class: 'vstack' }, make('h3', { text: 'MINER COMMENTS PER HOUR LIVE, BY HOUR' }), bars(hours, hourRange, 'minersPerHour', (v) => v.toFixed(1), 'pink'))),
      make('div', { class: 'twoCol' },
        make('div', { class: 'vstack' }, make('h3', { text: 'AVERAGE VIEWERS BY DAY' }), bars(days, (k) => DAYS[k], 'avgViewers', (v) => v.toFixed(1), 'cyan')),
        make('div', { class: 'vstack' }, make('h3', { text: 'MINER COMMENTS PER HOUR LIVE, BY DAY' }), bars(days, (k) => DAYS[k], 'minersPerHour', (v) => v.toFixed(1), 'pink'))),
      make('div', { class: 'vstack' },
        make('h3', { text: 'EVERY LIVE (CLICK ONE FOR ITS CHART)' }),
        make('div', { class: 'dashTableWrap' }, make('table', { class: 'dashTable trTable' },
          make('thead', {}, make('tr', {}, ['Date', 'Time', 'Length', 'Most viewers', 'Avg viewers', 'Comments', 'Miner comments', 'Pins', 'Joined', 'Likes'].map((h) => make('th', { text: h })))),
          make('tbody', {}, rows)))),
      make('p', { class: 'dim tiny', text: 'Logged by the app while it is connected to the TikTok LIVE. A live restarted within 15 minutes counts as one. "Per hour live" compares hours fairly even when you were live longer at some hours. Sales per live day are in Dashboard → Month.' }),
    );
    icons();
  }

  async function loadTrends() {
    T.loading = true;
    T.error = '';
    renderTrends();
    try {
      const res = await fetch('/api/live-log', { cache: 'no-store' });
      if (!res.ok) throw new Error(`The app answered ${res.status}.`);
      const data = await res.json();
      const keepLatest = T.pick === T.sessions.length - 1;
      T.sessions = buildSessions(data.lives || []);
      if (keepLatest) T.pick = T.sessions.length - 1;
      const status = byId('trendStatus');
      T.loading = false;
      renderTrends();
      renderReport();
      if (status) status.textContent = `Updated ${time(new Date())}`;
    } catch (err) {
      T.loading = false;
      T.error = `Could not read the live log. ${err.message || ''}`;
      renderTrends();
    }
  }


  /* ---------- Daily, weekly and monthly report: live activity and sales together ---------- */
  // Sales come from the daily tabs (DDMM) of each month's sales sheet, the same rows the Dashboard reads, and are
  // grouped by live day, week (Monday to Sunday) or month. Live activity comes from the live log above.
  const R = { mode: 'week', range: '3', cache: {}, loading: false, error: '', turn: 0 };
  try { Object.assign(R, JSON.parse(localStorage.getItem('trendReport') || '{}'), { cache: {}, loading: false, error: '', turn: 0 }); } catch { /* defaults */ }
  const saveR = () => { try { localStorage.setItem('trendReport', JSON.stringify({ mode: R.mode, range: R.range })); } catch { /* optional */ } };
  const peso = (n) => `${Number(n) < 0 ? '-' : ''}₱${Math.abs(Math.round(Number(n) || 0)).toLocaleString('en-PH')}`;
  const ymKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const liveDay = (d) => { try { if (typeof liveDayStart === 'function') return liveDayStart(d); } catch { /* fall back */ } const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const dayOnly = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const weekStart = (d) => { const x = dayOnly(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const FIRST_MONTH = new Date(2026, 5, 1); // June 2026, the first live with sales.
  function periodOf(d) {
    if (R.mode === 'day') { const x = dayOnly(d); return { key: x.getTime(), start: x, label: x.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }), short: x.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) }; }
    if (R.mode === 'week') {
      const x = weekStart(d); const e = new Date(x); e.setDate(e.getDate() + 6);
      const f = (y) => y.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
      return { key: x.getTime(), start: x, label: `${f(x)} – ${f(e)}, ${e.getFullYear()}`, short: `week of ${f(x)}` };
    }
    const x = new Date(d.getFullYear(), d.getMonth(), 1);
    return { key: x.getTime(), start: x, label: x.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }), short: x.toLocaleDateString('en-PH', { month: 'long' }) };
  }
  const prevWord = () => ({ day: 'last live day', week: 'last week', month: 'last month' }[R.mode]);
  function rangeMonths() {
    const now = liveDay(new Date());
    const count = R.range === 'all' ? (now.getFullYear() - FIRST_MONTH.getFullYear()) * 12 + now.getMonth() - FIRST_MONTH.getMonth() + 1 : Number(R.range) || 3;
    return Array.from({ length: Math.max(1, count) }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1)).filter((d) => d >= FIRST_MONTH || R.range !== 'all');
  }
  function sheetFor(key) {
    let link = '';
    try { if (typeof monthSheetLink === 'function') link = monthSheetLink(key); } catch { /* no month links in this version */ }
    const fromLink = String(link || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1];
    if (fromLink) return fromLink;
    try { return typeof sheetId === 'function' ? sheetId() : ''; } catch { return ''; }
  }
  function tabsOf(start) {
    const live = liveDay(new Date());
    const running = start.getFullYear() === live.getFullYear() && start.getMonth() === live.getMonth();
    const days = running ? live.getDate() : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    const mm = String(start.getMonth() + 1).padStart(2, '0');
    return Array.from({ length: days }, (_, i) => `${String(i + 1).padStart(2, '0')}${mm}`);
  }
  async function realTabs(id, start) {
    try { if (typeof existingMonthTabs === 'function') return await existingMonthTabs(id, start); } catch { /* below */ }
    const wanted = tabsOf(start);
    try {
      const names = ((await (await fetch(`/api/sheet/tabs?id=${encodeURIComponent(id)}`)).json()).tabs || []).map((t) => String(t.name).trim());
      return names.length ? wanted.filter((t) => names.includes(t)) : wanted;
    } catch { return wanted; }
  }
  /** Sales rows of one month, each with its live day as a date. Past months are read once per session. */
  async function monthRows(start, force) {
    const key = ymKey(start);
    const running = key === ymKey(liveDay(new Date()));
    const hit = R.cache[key];
    if (hit && !force && (!running || Date.now() - hit.at < 120000)) return hit.rows;
    const id = sheetFor(key);
    if (!id) throw new Error('Add the Google Sheet link in Settings → Google Sheet first.');
    const tabs = await realTabs(id, start);
    const res = await fetch(`/api/sheet/month?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(tabs.join(','))}&month=${key}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not read the sheet.');
    const rows = [];
    for (const r of data.found ? data.rows : []) {
      let d = null;
      const t = String(r.tab || '').match(/^(\d{2})(\d{2})$/);
      if (t) d = new Date(start.getFullYear(), Number(t[2]) - 1, Number(t[1]));
      else if (typeof expenseDate === 'function') { d = expenseDate(r.date); if (d) d.setFullYear(start.getFullYear()); }
      if (!d || d.getMonth() !== start.getMonth()) continue;
      // The same status as the Dashboard (dashRowStatus also marks orders in the TikTok RTS list as RTS).
      const clean = { ...r, order: String(r.order || ''), paid: String(r.paid || ''), mop: String(r.mop || ''), source: String(r.source || '') };
      let status = 'unpaid';
      try { status = typeof dashRowStatus === 'function' ? dashRowStatus(clean) : typeof dashStatus === 'function' ? dashStatus(clean) : 'unpaid'; } catch { /* keep unpaid */ }
      rows.push({ ...r, d, status });
    }
    // Only rows from the daily tabs (DDMM). Rows from a Summary or other tab are never counted.
    const kept = rows.filter((r) => r.tab);
    R.cache[key] = { rows: kept, at: Date.now() };
    return kept;
  }
  async function loadReport(force = false) {
    const turn = ++R.turn;
    R.loading = true; R.error = '';
    renderReport();
    const months = rangeMonths();
    const failed = [];
    for (const m of months) {
      try { await monthRows(m, force); } catch (err) { failed.push(`${m.toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })}: ${err.message}`); }
      if (turn !== R.turn) return;
      renderReport();
    }
    R.loading = false;
    R.error = failed.length ? `Could not read ${failed.join(' · ')}` : '';
    renderReport();
  }

  function buildReport() {
    const months = new Set(rangeMonths().map(ymKey));
    const periods = new Map();
    const get = (d) => {
      const p = periodOf(d);
      if (!periods.has(p.key)) periods.set(p.key, { ...p, days: new Set(), liveDays: new Set(), sessions: 0, minutes: 0, viewerSum: 0, viewerMinutes: 0, peak: 0, miners: 0, pins: 0, chats: 0, items: 0, free: 0, freeCost: 0, sales: 0, collected: 0, unpaid: 0, jj: 0, rts: 0, buyers: new Set(), capital: 0, hasCap: false });
      return periods.get(p.key);
    };
    for (const key of months) {
      for (const r of R.cache[key]?.rows || []) {
        if (['personal', 'cancelled'].includes(r.status)) continue;
        const p = get(r.d);
        p.days.add(dayOnly(r.d).getTime());
        const total = Number(r.total || r.amount) || 0;
        const qty = Math.max(1, Number(r.items) || 1);
        if (r.status === 'rts') { p.rts += 1; continue; }
        if (r.status === 'jj') { p.jj += Number(r.amount) || total; continue; }
        p.items += qty;
        if (r.status === 'free') {
          // A FREE item is still an item given out, and its bale capital is still a cost.
          p.free += qty;
          if (Number(r.capital) > 0) { p.freeCost += Number(r.capital); p.capital += Number(r.capital); }
          continue;
        }
        p.sales += total;
        const who = String(r.username || r.name || '').toLowerCase().replace(/^@+/, '').trim();
        if (who) p.buyers.add(who);
        if (r.status === 'paid') {
          p.collected += total;
          // Gross profit only where the sheet has CAPITAL filled in (an empty column is not a capital of 0).
          if (Number(r.capital) > 0) { p.capital += Number(r.capital); p.hasCap = true; }
        } else {
          const dp = Math.min(total, Number(r.dp) || 0);
          p.collected += dp; p.unpaid += total - dp;
        }
      }
    }
    const firstMonth = rangeMonths().slice(-1)[0];
    for (const s of T.sessions) {
      const day = liveDay(s.start);
      if (day < firstMonth) continue;
      const p = get(day);
      p.liveDays.add(dayOnly(day).getTime());
      p.sessions += 1; p.minutes += s.length; p.peak = Math.max(p.peak, s.peak);
      p.miners += s.miners; p.pins += s.pins; p.chats += s.chats;
      for (const m of s.minutes) if (m.viewers > 0) { p.viewerSum += m.viewers; p.viewerMinutes += 1; }
    }
    return [...periods.values()].map((p) => ({ ...p, lives: new Set([...p.days, ...p.liveDays]).size, buyers: p.buyers.size, avgViewers: p.viewerMinutes ? p.viewerSum / p.viewerMinutes : 0, profit: p.hasCap ? p.collected - p.capital : null }))
      .sort((a, b) => b.key - a.key);
  }

  // A week or month still running is compared with the whole of the one before, so say "so far" instead of a %.
  let runningKey = null;
  function change(now, before, money = false, running = false) {
    if (running) return before != null ? `so far · ${prevWord()}: ${money ? peso(before) : num(before)}` : 'so far';
    if (!before) return now ? 'new' : '';
    const pct = ((now - before) / Math.abs(before)) * 100;
    return `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(0)}% vs ${prevWord()}`;
  }
  function reportText(p, prev) {
    const lines = [
      `MYMP LIVE SELLING REPORT · ${({ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY' })[R.mode]}`,
      p.label,
      '',
      `Lives: ${p.lives}${p.minutes ? ` (${length(p.minutes)} live)` : ''}`,
      `Items: ${num(p.items)}${p.free ? ` (${num(p.free)} free)` : ''}`,
      `Buyers: ${num(p.buyers)}`,
      `Sales: ${peso(p.sales)}${prev ? ` (${change(p.sales, prev.sales, true, p.key === runningKey)})` : ''}`,
      `Collected: ${peso(p.collected)}`,
      `Not paid yet: ${peso(p.unpaid)}`,
      p.jj ? `JJ (not checked out): ${peso(p.jj)}` : '',
      p.rts ? `RTS: ${p.rts}` : '',
      p.profit != null ? `Gross profit (collected less capital of paid and free items, before fees): ${peso(p.profit)}` : '',
      p.viewerMinutes ? `Viewers: ${p.avgViewers.toFixed(1)} on average, ${num(p.peak)} at most` : '',
      p.sessions ? `Miner comments: ${num(p.miners)} · Pins: ${num(p.pins)} · Comments: ${num(p.chats)}` : '',
    ];
    return lines.filter((l, i) => l !== '' || i === 2).join('\n');
  }

  function renderReport() {
    const box = byId('trendReport');
    if (!box) return;
    const rows = buildReport();
    const cur = rows[0];
    const prev = rows[1];
    runningKey = R.mode === 'day' ? null : periodOf(liveDay(new Date())).key;
    const run = cur && cur.key === runningKey;
    const seg = make('span', { class: 'seg' }, [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']].map(([v, t]) => make('button', { type: 'button', class: R.mode === v ? 'active' : '', text: t, onclick: () => { R.mode = v; saveR(); renderReport(); } })));
    const range = make('select', { 'aria-label': 'Sales from', onchange: (e) => { R.range = e.target.value; saveR(); loadReport(); } },
      [['1', 'This month'], ['3', 'Last 3 months'], ['6', 'Last 6 months'], ['all', 'All, since June 2026']].map(([v, t]) => { const o = make('option', { value: v, text: t }); if (R.range === v) o.selected = true; return o; }));
    const copyBtn = make('button', { type: 'button', class: 'chipBtn amber', disabled: cur ? null : 'disabled', title: 'Copy the newest report as text, ready to paste in a chat',
      onclick: async (e) => { try { await navigator.clipboard.writeText(reportText(cur, prev)); e.currentTarget.textContent = 'Copied!'; } catch { e.currentTarget.textContent = 'Copy failed'; } } }, 'Copy report');
    const status = R.loading ? 'Reading the daily tabs…' : (R.error || (cur ? `Sales from the daily tabs, ${rangeMonths().length === 1 ? 'this month' : `last ${rangeMonths().length} months`}` : ''));
    const head = make('div', { class: 'row between wrap' },
      make('h3', { text: 'SALES AND LIVE REPORT' }),
      make('span', { class: 'row wrap', style: 'gap:8px' }, seg, make('label', { class: 'row', style: 'flex-direction:row;align-items:center;gap:6px;white-space:nowrap' }, 'Sales from ', range), copyBtn,
        make('button', { type: 'button', class: 'chipBtn', title: 'Read the sheet again', onclick: () => loadReport(true) }, 'Reload sales')));
    if (!cur) {
      box.replaceChildren(head, make('p', { class: 'dim tiny', text: status || 'No sales or lives in this range yet.' }));
      return;
    }
    const word = ({ day: 'Latest live day', week: 'This week', month: 'This month' })[R.mode];
    const tiles = make('div', { class: 'dashGrid' },
      tile(`${word}: sales`, peso(cur.sales), `${cur.label}${prev ? ` · ${change(cur.sales, prev.sales, true, run)}` : ''}`, 'good'),
      tile('Collected', peso(cur.collected), `not paid yet ${peso(cur.unpaid)}`, 'info'),
      tile('Items', num(cur.items), `${cur.free ? `${num(cur.free)} free (capital ${peso(cur.freeCost)}) · ` : ''}${prev ? change(cur.items, prev.items, false, run) : ''}`, ''),
      tile('Buyers', num(cur.buyers), prev ? change(cur.buyers, prev.buyers, false, run) : '', ''),
      tile('Lives', num(cur.lives), cur.minutes ? `${length(cur.minutes)} live` : 'time live not logged', ''),
      tile('Viewers', cur.viewerMinutes ? cur.avgViewers.toFixed(1) : '—', cur.viewerMinutes ? `average · most ${num(cur.peak)}` : 'not logged for this period', 'info'),
      tile('Miner comments', cur.sessions ? num(cur.miners) : '—', cur.sessions ? `${num(cur.pins)} pins` : 'not logged for this period', 'warn'),
    );
    const max = Math.max(1, ...rows.map((p) => p.sales));
    const dash = (v, ok) => (ok ? v : '—');
    const table = make('div', { class: 'dashTableWrap trReportWrap' }, make('table', { class: 'dashTable trReport' },
      make('thead', {}, make('tr', {}, [({ day: 'Live day', week: 'Week', month: 'Month' })[R.mode], 'Lives', 'Time live', 'Avg viewers', 'Most viewers', 'Miner comments', 'Pins', 'Items', 'Free', 'Buyers', 'Sales', 'Collected', 'Not paid yet', 'JJ', 'RTS', 'Gross profit', ''].map((h) => make('th', { text: h })))),
      make('tbody', {}, rows.map((p) => make('tr', {},
        make('td', { text: p.label }),
        make('td', { text: num(p.lives) }),
        make('td', { text: dash(length(p.minutes), p.sessions) }),
        make('td', { text: dash(p.avgViewers.toFixed(1), p.viewerMinutes) }),
        make('td', { text: dash(num(p.peak), p.viewerMinutes) }),
        make('td', { text: dash(num(p.miners), p.sessions) }),
        make('td', { text: dash(num(p.pins), p.sessions) }),
        make('td', { text: num(p.items) }),
        make('td', { text: p.free ? `${num(p.free)}${p.freeCost ? ` · ${peso(p.freeCost)}` : ''}` : '—', title: 'FREE items and their bale capital' }),
        make('td', { text: num(p.buyers) }),
        make('td', { class: 'okText', text: peso(p.sales) }),
        make('td', { class: 'okText', text: peso(p.collected) }),
        make('td', { class: 'amberText', text: peso(p.unpaid) }),
        make('td', { class: 'pinkText', text: p.jj ? peso(p.jj) : '—' }),
        make('td', { text: p.rts ? num(p.rts) : '—' }),
        make('td', { text: p.profit != null ? peso(p.profit) : '—' }),
        make('td', {}, make('span', { class: 'trSalesBar', style: `width:${Math.round((p.sales / max) * 100)}%` })))))));
    box.replaceChildren(head, tiles, table, make('p', { class: 'dim tiny', text: `${status}. Sales = items mined that are paid, checked out or not paid yet (not JJ, RTS, cancelled, FREE or PERSONAL), the same rows as the Dashboard. Items include FREE items; their bale capital is in Free and comes off the gross profit. Collected = paid plus downpayments. Gross profit = collected less the capital of paid and FREE items, before TikTok fees, RTS fees and expenses (net income is in Dashboard → Month). Weeks run Monday to Sunday. Viewers, time live and miner comments are logged from Dec 9, 2026.` }));
  }

  const PAGES = ['dashModal', 'baleModal', 'helpModal'];
  function openTrends() {
    for (const id of PAGES) if (byId(id)) byId(id).hidden = true;
    byId('trendModal').hidden = false;
    window.scrollTo(0, 0);
    loadTrends();
    loadReport();
    clearInterval(T.timer);
    T.timer = setInterval(() => { if (byId('trendModal').hidden) { clearInterval(T.timer); return; } loadTrends(); }, 60000);
  }

  function init() {
    if (byId('liveStats')) startStats();
    const btn = byId('trendBtn');
    if (btn && byId('trendModal')) {
      btn.addEventListener('click', openTrends);
      byId('trendRefresh')?.addEventListener('click', () => { loadTrends(); loadReport(true); });
      // Opening Dashboard, Bales or Help closes Trends.
      for (const id of ['dashBtn', 'baleBtn', 'helpBtn']) byId(id)?.addEventListener('click', () => { byId('trendModal').hidden = true; }, true);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}());
