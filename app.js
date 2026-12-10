'use strict';
// Comment text is untrusted: it only ever reaches the page through textContent.

const $ = (id) => document.getElementById(id);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const nb = window.niimbluelib;

const SAMPLE_PINS = [
  { username: '@demo_buyer1', displayName: 'Demo Buyer 1', comment: 'mine mi', price: 280 },
  { username: '@demo_buyer2', displayName: 'Demo Buyer 2', comment: 'mine 250 dress', price: 250 },
  { username: '@demo_buyer3', displayName: 'Demo Buyer 3', comment: 'mine 350 blue jacket', price: 350 },
  { username: '@demo_buyer4', displayName: 'Demo Buyer 4', comment: 'mine 150 top', price: 150 },
  { username: '@demo_buyer5', displayName: 'Demo Buyer 5', comment: 'mine 450 floral set', price: 450 },
  { username: '@demo_buyer6', displayName: 'Demo Buyer 6', comment: 'mine 650 blazer', price: 650 },
];
const SAMPLE_COMMENTS = [
  { username: '@demo_buyer7', displayName: 'Demo Buyer 7', message: 'mine 280 please' },
  { username: '@demo_buyer2', displayName: 'Demo Buyer 2', message: 'mine 250 next' },
  { username: '@demo_buyer3', displayName: 'Demo Buyer 3', message: 'mine 350 please' },
  { username: '@demo_buyer4', displayName: 'Demo Buyer 4', message: 'mine 150 top' },
  { username: '@demo_buyer5', displayName: 'Demo Buyer 5', message: 'mine 450' },
  { username: '@demo_buyer8', displayName: 'Demo Buyer 8', message: 'how much is this?' },
  { username: '@demo_buyer9', displayName: 'Demo Buyer 9', message: 'mine 280 for me' },
];

const DEFAULTS = {
  platform: 'tiktok',
  hostHandle: '',
  fbVideoId: '',
  eulerApiKey: '',
  fbAccessToken: '',
  fbPageName: '',
  customLogoUrl: '',
  logoType: 'brand_script',
  logoSize: 'large',
  cleanThermalLogo: true,
  dateFormat: 'full_date',
  currencySymbol: '₱',
  paperSizeMode: '50x30',
  activePaperSize: '50x30',
  liveAutoConnect: true,
  sheetWriteUrl: '',
  sheetTabOverride: '',
  liveDayStartHour: 6, // Before this hour still counts as the previous live day (a live past midnight).
  sheetUrl: '',
  extraSheetUrls: '',
  autoPrint: false,
  autoPrintMode: 'preview_confirm',
  showAlignmentGuides: false,
  niimbotOffsetX: 0,
  niimbotOffsetY: 4,
  soundAlerts: true,
  qrType: 'fb_page',
  qrCustomUrl: '',
  qrLabel: 'FB PAGE',
  pricePresets: [150, 250, 350, 450, 650],
  fixedPrices: true,
  wordPrices: 'mine=129, lock=149, lak=149',
  // Price boxes: the final price of mine, lock, grab and auto lock. Blank = not used.
  priceBase: '',
  lockPrice: null,
  grabPrice: null,
  autoPrice: null,
  // Old add-on boxes (only read once, to turn them into final prices).
  addLock: '',
  addGrab: '',
  addAuto: '',
  // Payment First discounts by item price, set before the live: "0-199=10, 200-299=20, 300+=30" or "180=10, 250=20".
  pfDiscounts: '',
  payDefault: 'auto',
  printerConnectionMode: 'ble',
  flashOffsetX: 0,
  flashOffsetY: 0,
  flashFlip: false,
  flashInvert: false,
  flashGapSensor: false,
  shipPrinter: '', // Windows printer for shipping labels; empty = use the print window
  rollLoaded: 'sticker', // Roll in the printer: 'sticker' (50x30, live) or 'shipping' (100x150)
  niimbotModelKey: 'auto',
  niimbotDensity: 3,
  labelQuantity: 1,
  blePacingMs: 10,
};
const JJ_DEFAULTS = {
  alertsEnabled: true, soundEnabled: true, returnAlertsEnabled: true, returnSoundEnabled: true, soundVolume: 0.8,
  voiceName: '', jjPhrase: '', rtsPhrase: '', joinPhrase: '', newMinerPhrase: '',
  newMinerAlertsEnabled: true, newMinerAlertAt: 3,
};
const RETURN_REASONS = {
  damaged: 'Damaged item reported',
  suspected_swap: 'Suspected item swap — verify before acting',
  declined_no_funds: 'Previously declined delivery / no funds',
};

/* ---------- storage ---------- */

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    toast('Could not save on this device', 'Browser storage is full or blocked.', 'error');
  }
}

const S = { ...DEFAULTS, ...load('mymp_app_settings', {}) };
// The price boxes now hold the final price of mine, lock, grab and auto lock (no add-ons). The numbers
// already typed in the old boxes are kept as they are, and the word prices and quick prices are rebuilt from them.
if (S.lockPrice === null || S.grabPrice === null || S.autoPrice === null) {
  const keepPrice = (v) => (Number(v) > 0 ? Number(v) : '');
  if (S.lockPrice === null) S.lockPrice = keepPrice(S.addLock);
  if (S.grabPrice === null) S.grabPrice = keepPrice(S.addGrab);
  if (S.autoPrice === null) S.autoPrice = keepPrice(S.addAuto);
  applyPriceBoxes();
  store('mymp_app_settings', S);
}
// The word prices always follow the PRICE SETUP boxes (so a new word, such as "auto", works at once).
applyPriceBoxes();
// v2 sticker position: the label is now placed 3 mm from the sticker's left edge, so it lands in
// the same spot in Chrome and Edge whatever paper width the browser uses. Old X nudges are cleared once.
if (!load('mymp_pos_v2', false)) { S.niimbotOffsetX = 0; store('mymp_app_settings', S); store('mymp_pos_v2', true); }
const jj = {
  settings: { ...JJ_DEFAULTS, ...load('mymp_jj_settings', {}) },
  miners: load('mymp_jj_miners', {}),
  returns: load('mymp_jj_returns', {}),
  minerAlerts: load('mymp_jj_miner_alerts', []),
  returnAlerts: load('mymp_jj_return_alerts', []),
};
let ledger = load('mymp_ledger', []);
let buyer = null;
let comments = [];
let feedFilter = 'all';
let pending = null;   // Label waiting in the preview window.

const saveSettings = () => store('mymp_app_settings', S);
// FlashLabel Bluetooth is hidden in this app (USB only): a saved Bluetooth choice goes back to System Print.
if (S.printerConnectionMode === 'flashble' && !window.PHONE_APP && document.querySelector('[data-value="flashble"]')?.hidden) { S.printerConnectionMode = 'system'; saveSettings(); }
// On a phone, the laptop's printer choice (USB / Windows printer) does not apply: start with the printer's own app.
if (window.PHONE_APP && !S.phonePrinterPicked) {
  if (!['share', 'ble', 'flashble', 'demo'].includes(S.printerConnectionMode)) S.printerConnectionMode = 'share';
  S.phonePrinterPicked = true;
  saveSettings();
}
if (window.PHONE_APP) { const b = document.querySelector('[data-value="flashble"]'); if (b) b.hidden = false; }

// The old pacing choices were slower than the printer library's tested default.
if (!S.pacingMigrated) {
  S.blePacingMs = 10;
  S.pacingMigrated = true;
  saveSettings();
}

// Filled in once, so clearing the link in Settings later really does turn sending off.
if (!S.sheetWriteSeeded) {
  S.sheetWriteUrl = S.sheetWriteUrl || '';
  S.sheetWriteSeeded = true;
  saveSettings();
}
// November 2026: moved to a new sheet, which has its own script. Done once, so a link typed in later stays.
const NOV_2026_WRITE_URL = '';
if (!S.sheetNov2026Migrated) {
  if (S.sheetUrl.includes('not-on-the-phone')) S.sheetUrl = DEFAULTS.sheetUrl;
  if (S.sheetWriteUrl.includes('not-on-the-phone')) S.sheetWriteUrl = NOV_2026_WRITE_URL;
  S.sheetNov2026Migrated = true;
  saveSettings();
}
const saveJj = () => {
  store('mymp_jj_settings', jj.settings);
  store('mymp_jj_miners', jj.miners);
  store('mymp_jj_returns', jj.returns);
  store('mymp_jj_miner_alerts', jj.minerAlerts);
  store('mymp_jj_return_alerts', jj.returnAlerts);
};
const saveLedger = () => store('mymp_ledger', ledger);

/* ---------- small helpers ---------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'data') Object.assign(node.dataset, value);
    else node.setAttribute(key, value);
  }
  node.append(...children.filter(Boolean));
  return node;
}
const icon = (name) => el('i', { 'data-lucide': name });
const drawIcons = () => window.lucide.createIcons({ attrs: { width: 14, height: 14 } });
const timeNow = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const money = (value) => `${S.currencySymbol}${value}`;
const handleKey = (text) => String(text ?? '').trim().replace(/^@+/, '').toLowerCase();
const clampQty = (value) => Math.min(20, Math.max(1, Number(value) || 1));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let toastTimer;
function toast(title, sub = '', type = 'success', ms = 4000) {
  $('toast').hidden = false;
  $('toast').className = `toast ${type}`;
  $('toastTitle').textContent = title;
  $('toastSub').textContent = sub;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}

function log(line) {
  const box = $('debugLog');
  box.textContent = `${timeNow()} ${line}\n${box.textContent}`.slice(0, 6000);
}

/* ---------- sounds ---------- */

let audio;
function audioContext() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    return audio;
  } catch { return null; }
}
function tone(notes, gain = 0.12) {
  const ctx = audioContext();
  if (!ctx) return;
  const start = ctx.currentTime;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = 'square';
  notes.forEach(([freq, at]) => osc.frequency.setValueAtTime(freq, start + at));
  vol.gain.setValueAtTime(Math.max(0.0001, gain), start);
  vol.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
  osc.connect(vol);
  vol.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + 0.28);
}
const beep = () => { if (S.soundAlerts) tone([[880, 0], [1174, 0.08]], 0.05); };
const printChime = () => { if (S.soundAlerts) tone([[987.77, 0], [1318.51, 0.08]]); };

/** Makes a TikTok name sayable: no emoji, no @, and dots and underscores become pauses. */
function speakableName(text) {
  return String(text ?? '')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}️‍]/gu, '')
    .replace(/^@+/, '')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const jjAlertText = (name) => `JJ alert: ${name}`;
const rtsAlertText = (name) => `RTS alert: ${name}`;
const newMinerAlertText = (name, mineNumber) => `${name}, this is mine number ${mineNumber} today`;
// What the voice says. Each phrase can be changed in Settings; an empty box uses the standard words.
const PHRASE_DEFAULTS = { jjPhrase: 'JJ alert: {name}', rtsPhrase: 'RTS alert: {name}', joinPhrase: '{name}, {type}, joined the live', newMinerPhrase: '{name}, this is mine number {number} today' };
function spokenPhrase(key, vars) {
  const text = String(jj.settings[key] || '').trim() || PHRASE_DEFAULTS[key];
  return text.replace(/\{(name|type|number)\}/gi, (match, k) => String(vars[k.toLowerCase()] ?? ''));
}

// Alerts wait their turn so none is cut off, but a busy live must not build up a long backlog.
const MAX_SPOKEN_WAITING = 3;
let spokenWaiting = 0;
/**
 * The voice that reads Tagalog most clearly. A Filipino voice first (Microsoft Edge has
 * "Angelo" and "Blessica" Filipino voices), then Indonesian or Malay, which say Tagalog words
 * the way they are spelled, and only then the default English voice.
 */
function alertVoice() {
  const voices = speechSynthesis.getVoices();
  const chosen = jj.settings.voiceName && voices.find((v) => v.name === jj.settings.voiceName); // picked in Settings -> Alert voice
  if (chosen) return chosen;
  const by = (re) => voices.filter((v) => re.test(v.lang));
  const natural = (list) => list.find((v) => /natural|online|google/i.test(v.name)) ?? list[0];
  return natural(by(/^(fil|tl)\b/i)) ?? natural(by(/^id\b|^in\b/i)) ?? natural(by(/^ms\b/i)) ?? null;
}
if ('speechSynthesis' in window) speechSynthesis.getVoices(); // Starts loading the voice list early.

function sayAlert(text) {
  if (!('speechSynthesis' in window) || spokenWaiting >= MAX_SPOKEN_WAITING) return;
  const voice = new SpeechSynthesisUtterance(text);
  const picked = alertVoice();
  if (picked) { voice.voice = picked; voice.lang = picked.lang; }
  voice.volume = Math.max(0, Math.min(1, jj.settings.soundVolume));
  voice.rate = 0.9;
  spokenWaiting += 1;
  voice.onend = () => { spokenWaiting -= 1; };
  voice.onerror = () => { spokenWaiting -= 1; };
  speechSynthesis.speak(voice);
}

/* ---------- timers that keep running while this tab is not in front ---------- */

// Chrome slows page timers to about once a second when the tab is hidden, and the printer
// library waits on a timer before every row of the label. Worker timers are not slowed.
const sleepInWorker = (() => {
  const waiting = new Map();
  let nextId = 0;
  let worker = null;
  const wakeAll = () => {
    worker = null;
    for (const wake of waiting.values()) wake();
    waiting.clear();
  };
  try {
    // Windows timers overshoot short waits by many milliseconds, and the wait before each label
    // row adds up. Short waits count the clock instead. This only occupies the worker's own thread.
    const code = `onmessage = ({ data: { id, ms } }) => {
      if (ms > 25) { setTimeout(() => postMessage(id), ms); return; }
      const end = performance.now() + ms;
      while (performance.now() < end);
      postMessage(id);
    };`;
    worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    worker.onmessage = (e) => {
      waiting.get(e.data)?.();
      waiting.delete(e.data);
    };
    worker.onerror = wakeAll;
  } catch { worker = null; }
  return (ms) => new Promise((resolve) => {
    if (!worker) { setTimeout(resolve, ms); return; }
    const id = ++nextId;
    waiting.set(id, resolve);
    worker.postMessage({ id, ms });
  });
})();
nb.Utils.sleep = sleepInWorker;

/* ---------- printer ---------- */

/** Counts Bluetooth writes for one label, to show whether the wait is in the writes or the pacing. */
function measureWrites(channel) {
  const stats = { packets: 0, writeMs: 0 };
  const write = channel.writeValueWithoutResponse;
  channel.writeValueWithoutResponse = async (data) => {
    const startedAt = performance.now();
    try {
      return await write.call(channel, data);
    } finally {
      stats.packets += 1;
      stats.lastWriteAt = performance.now();
      stats.writeMs += stats.lastWriteAt - startedAt;
    }
  };
  return { stats, stop: () => { delete channel.writeValueWithoutResponse; } };
}

/**
 * Turbo: puts two label rows in one Bluetooth write. Timing showed the Bluetooth link carries about
 * one write every 40ms however fast the app sends, so fewer writes is what can shorten the wait.
 * Off by default, because not every printer may accept this.
 */
function bundleRows(channel, paceMs) {
  const ROW_COMMANDS = new Set([131, 132, 133]);
  const MAX_BYTES = 122;
  const write = channel.writeValueWithoutResponse.bind(channel);
  let parts = [];
  let size = 0;
  const flush = async () => {
    if (!size) return;
    const joined = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    parts = [];
    size = 0;
    await sleepInWorker(paceMs);
    await write(joined.buffer);
  };
  channel.writeValueWithoutResponse = async (data) => {
    const bytes = new Uint8Array(data);
    if (bytes[0] !== 0x55 || bytes[1] !== 0x55 || !ROW_COMMANDS.has(bytes[2])) {
      await flush(); // Anything else, such as page end, must follow every row before it.
      return write(data);
    }
    if (size + bytes.length > MAX_BYTES) await flush();
    parts.push(bytes);
    size += bytes.length;
    return undefined;
  };
}

const printer = {
  client: null,
  connected: false,
  connecting: false,
  detectedPaper: null,

  selectedMeta() {
    if (this.connected) {
      const meta = this.client?.getModelMetadata();
      if (meta) return meta;
    }
    return S.niimbotModelKey === 'auto' ? null : nb.getPrinterMetaByModel(S.niimbotModelKey);
  },
  dpi() { return this.selectedMeta()?.dpi === 300 ? 300 : 203; },
  name() { return this.client?.getModelMetadata()?.model ?? 'Niimbot'; },

  makeClient() {
    if (this.client) return;
    this.client = new nb.NiimbotBluetoothClient();
    this.client.setFetchRfidOnPrintEnd(false); // The roll is read on connect. Re-reading delays the next label.
    // Same check as the library's, on the timer above so a hidden tab does not slow it.
    const { protocol } = this.client;
    protocol.waitUntilPrintFinishedByStatusPoll = async (pages, intervalMs = 300) => {
      for (;;) {
        await sleepInWorker(intervalMs);
        const status = await protocol.getPrintStatus(2);
        if (status.page === pages) return;
      }
    };
    this.client.on('disconnect', () => {
      this.connected = false;
      refresh();
      toast('Printer disconnected', 'Turn it on and click Pair Niimbot.', 'error');
    });
  },

  async connect(authorizedDevice) {
    this.makeClient();
    this.connecting = true;
    refresh();
    try {
      const info = await this.client.connect(authorizedDevice ? { authorizedDevice } : undefined);
      if (info?.deviceName) store('mymp_niimbot_name', info.deviceName);
      this.client.setPacketInterval(Number(S.blePacingMs) || 10);
      this.connected = true;
      this.readRoll();
    } finally {
      this.connecting = false;
      refresh();
    }
  },

  /** Reconnects without the picker. Only works when Chrome already remembers the printer. */
  async reconnectRemembered() {
    if (typeof navigator.bluetooth?.getDevices !== 'function') return;
    try {
      const devices = await navigator.bluetooth.getDevices();
      const saved = load('mymp_niimbot_name', '');
      const device = devices.find((d) => d.name === saved);
      if (device) await this.connect(device);
    } catch { /* The printer is off or out of range: pairing by hand still works. */ }
  },

  readRoll() {
    const info = this.client.getRfidInfo?.()?.labelRfidInfo;
    const text = `${info?.barCode ?? ''} ${info?.serialNumber ?? ''}`.toLowerCase();
    this.detectedPaper = /40[*x]?20/.test(text) ? '40x20'
      : /50[*x]?30/.test(text) || info?.allPaper === 230 ? '50x30'
        : info?.allPaper === 320 || info?.allPaper === 160 ? '40x20' : null;
    refresh();
  },

  async print(canvas, copies) {
    const meta = this.selectedMeta();
    const direction = meta?.printDirection ?? 'top';
    const across = direction === 'top' ? canvas.width : canvas.height;
    if (meta?.printheadPixels && across > meta.printheadPixels) {
      throw new Error(`This label is too wide for the ${meta.model}. Its printhead is ${Math.floor((meta.printheadPixels * 25.4) / meta.dpi)} mm wide.`);
    }
    const taskName = this.client.getPrintTaskType()
      ?? (meta ? nb.findPrintTask(meta.model) : undefined)
      ?? 'B1';
    const density = meta
      ? Math.min(meta.densityMax, Math.max(meta.densityMin, Number(S.niimbotDensity)))
      : Number(S.niimbotDensity);
    const paceMs = Number(S.blePacingMs) || 10;
    const turbo = Boolean(S.bleTurbo && this.client.channel);
    this.client.setPacketInterval(turbo ? 0 : paceMs); // In Turbo the wait happens before each joined write.
    this.client.stopHeartbeat(); // Status checks would compete with the label data.
    const image = nb.ImageEncoder.encodeCanvas(canvas, nb.PageColorType.SingleColor, direction);
    const task = this.client.protocol.newPrintTask(taskName, { totalPages: copies, density, labelType: nb.LabelType.WithGaps });
    const probe = this.client.channel ? measureWrites(this.client.channel) : null;
    if (turbo) bundleRows(this.client.channel, paceMs);
    try {
      const startedAt = performance.now();
      await task.printInit();
      const initAt = performance.now();
      await task.printPage(image, copies);
      const sentAt = performance.now();
      const packets = probe?.stats.packets ?? 0;
      const writeMs = probe?.stats.writeMs ?? 0;
      // After the last write the app is only waiting for the printer to confirm the page.
      const confirmMs = probe?.stats.lastWriteAt ? sentAt - probe.stats.lastWriteAt : 0;
      probe?.stop();
      await task.waitForPageFinished();
      await task.waitForFinished();
      return {
        initMs: initAt - startedAt,
        pageMs: sentAt - initAt,
        finishMs: performance.now() - sentAt,
        packets,
        writeMs,
        confirmMs,
        model: meta?.model ?? 'unknown model',
        task: taskName,
      };
    } finally {
      probe?.stop();
      await task.printEnd().catch(() => {});
      this.client.setPacketInterval(paceMs);
      if (this.connected) this.client.startHeartbeat();
    }
  },
};

// Auto-Detect with a Windows printer: the paper size saved for the DEFAULT Windows printer
// (the one auto-print uses), such as "TIKTOK (50X30)". Read again every minute and on changes.
const winPaper = { printer: '', paper: null, size: null, at: 0, loading: false, error: '' };

/** '50x30' or '40x20' for a sticker-sized paper (either way round), otherwise null. */
function stickerSizeOf(p) {
  if (!p) return null;
  const short = Math.min(p.width, p.height);
  const long = Math.max(p.width, p.height);
  if (Math.abs(short - 30) <= 3 && Math.abs(long - 50) <= 4) return '50x30';
  if (Math.abs(short - 20) <= 3 && Math.abs(long - 40) <= 4) return '40x20';
  return null;
}

const autoFromWindows = () => S.paperSizeMode === 'auto' && S.printerConnectionMode === 'system';

async function refreshWinPaper(force = false) {
  if (S.printerConnectionMode !== 'system' || winPaper.loading) return;
  if (!force && Date.now() - winPaper.at < 60000) return;
  winPaper.loading = true;
  try {
    const res = await fetch('/api/printer-default');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.status);
    winPaper.printer = data.name || '';
    winPaper.paper = data.paper;
    winPaper.size = stickerSizeOf(data.paper);
    winPaper.error = '';
  } catch (err) {
    winPaper.error = err.message || String(err);
  } finally {
    winPaper.at = Date.now();
    winPaper.loading = false;
    refresh();
  }
  if (autoFromWindows() && winPaper.size && queue.length) pumpQueue(); // Stickers held for the wrong paper print now.
}
setInterval(() => refreshWinPaper(), 60000);

function renderAutoPaper() {
  const note = $('autoPaperNote');
  if (!note) return;
  let text = "Niimbot: reads the roll's RFID chip. Windows printer: reads the default printer's paper size.";
  let warn = false;
  if (S.paperSizeMode === 'auto' && S.printerConnectionMode === 'ble') {
    text = printer.detectedPaper ? `Niimbot roll detected: ${printer.detectedPaper.replace('x', '×')} mm.` : "Niimbot: reads the roll's RFID chip once the printer is connected.";
  } else if (autoFromWindows()) {
    const p = winPaper.paper;
    const paperName = p ? (p.name && /\d/.test(p.name) ? p.name : `${Math.round(p.width)} × ${Math.round(p.height)} mm`) : '';
    if (winPaper.error) { text = `Could not read the Windows printer: ${winPaper.error}. Using ${(S.activePaperSize || '50x30').replace('x', '×')}.`; warn = true; } else if (!winPaper.at) text = 'Reading your default Windows printer…';
    else if (!p) { text = `Windows does not say the paper size of "${winPaper.printer}". Using ${(S.activePaperSize || '50x30').replace('x', '×')}.`; warn = true; } else if (winPaper.size) text = `Windows printer "${winPaper.printer}": ${paperName} → ${winPaper.size.replace('x', '×')} mm stickers.`;
    else { text = `⚠ The default Windows printer "${winPaper.printer}" is set to ${paperName}, not a sticker size. Stickers wait until the default printer is your 50×30 (or 40×20) sticker printer.`; warn = true; }
  } else if (S.paperSizeMode === 'auto') {
    text = 'Works with Niimbot Bluetooth or a Windows printer (System Print). Now using 50×30.';
  }
  note.textContent = text;
  note.classList.toggle('amberText', warn);
}

function activePaper() {
  if (S.paperSizeMode === 'auto') {
    if (S.printerConnectionMode === 'ble' && printer.detectedPaper) return printer.detectedPaper;
    if (autoFromWindows() && winPaper.size) return winPaper.size;
    return S.activePaperSize || '50x30';
  }
  return S.paperSizeMode;
}

function systemPrint(canvas, copies, paper) {
  const [w, h] = paper === '40x20' ? [40, 20] : [50, 30];
  const src = canvas.toDataURL('image/png');
  const frame = el('iframe', { title: 'Niimbot label print', 'aria-hidden': 'true', style: 'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0' });
  document.body.append(frame);
  const doc = frame.contentDocument;
  const style = doc.createElement('style');
  // Label anchored to the left edge (not centred): Edge can use a wider page than 50 mm, and a
  // centred label then lands about 1 cm off on the sticker.
  // No fixed page size, so the paper picked in the print window is used (the FlashLabel's 50x30
  // stickers). The label keeps its ${w}x${h} shape at about 46x27.5 mm, a little smaller
  // than the sticker and moved down slightly, so the printer never cuts off the logo, date or
  // store name, or spills the bottom onto the next sticker.
  style.textContent = `@page{margin:0}html,body{margin:0;padding:0}
    img{display:block;width:auto;height:auto;max-width:48mm;max-height:27.5mm;margin:1.2mm 0 0 3mm;
      break-inside:avoid;break-after:page}img:last-child{break-after:auto}`;
  doc.head.append(style);
  for (let i = 0; i < copies; i++) {
    const img = doc.createElement('img');
    img.src = src;
    doc.body.append(img);
  }
  return new Promise((resolve) => {
    // Printing moves the cursor to the hidden print frame: give it back to the sheet afterwards.
    let typingIn = null;
    const done = () => {
      frame.remove();
      if (typingIn) typingIn.focus({ preventScroll: true });
      resolve();
    };
    frame.contentWindow.addEventListener('afterprint', done, { once: true });
    setTimeout(done, 120000);
    setTimeout(() => {
      if (document.activeElement?.id === 'sheetViewFrame') typingIn = document.activeElement;
      frame.contentWindow.focus();
      frame.contentWindow.print();
    }, 250);
  });
}

/* ---------- FlashLabel over Bluetooth (TEST) ---------- */
// The FlashLabel (Y41BT) has no published Bluetooth protocol. This test mode sends TSPL, the label
// language most printers of this kind understand, over the usual printer write channels. If a
// label prints wrong, the settings under FlashLabel Bluetooth flip, invert or move it.
const FLASH_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];
const flash = {
  device: null,
  ch: null,
  connected: false,
  connecting: false,
  name() { return this.device?.name || 'FlashLabel'; },

  async connect() {
    this.connecting = true;
    refresh();
    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: 'Y41' }, { namePrefix: 'Flash' }, { namePrefix: 'FLASH' }],
        optionalServices: FLASH_SERVICES,
      });
      device.addEventListener('gattserverdisconnected', () => {
        if (!this.connected) return;
        this.connected = false;
        this.ch = null;
        toast('FlashLabel disconnected', 'Turn it on and click Pair FlashLabel.', 'error');
        refresh();
      });
      const server = await device.gatt.connect();
      // Known print channels first; otherwise the first channel that accepts writes.
      const PREFERRED = ['2af1', 'ff02', 'ffe1', 'ae01', '49535343-8841-43f4-a8d4-ecbe34729bb3', 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'];
      const writable = [];
      for (const service of await server.getPrimaryServices()) {
        for (const c of await service.getCharacteristics()) {
          const p = c.properties;
          log(`flash: service ${service.uuid} channel ${c.uuid} write=${p.write} fast=${p.writeWithoutResponse} notify=${p.notify}`);
          if (p.writeWithoutResponse || p.write) writable.push(c);
        }
      }
      const short = (uuid) => (/^0000(....)-0000-1000-8000-00805f9b34fb$/.exec(uuid)?.[1] ?? uuid);
      const ch = writable.find((c) => PREFERRED.includes(short(c.uuid))) ?? writable[0] ?? null;
      if (!ch) {
        device.gatt.disconnect();
        throw new Error('This printer has no print channel the app recognises.');
      }
      log(`flash: ${device.name} via service ${ch.service.uuid}, channel ${ch.uuid}`);
      this.device = device;
      this.ch = ch;
      this.connected = true;
    } finally {
      this.connecting = false;
      refresh();
    }
  },

  async disconnect() {
    this.connected = false;
    this.ch = null;
    this.device?.gatt?.disconnect();
  },

  async send(bytes) {
    log(`flash: sending ${bytes.length} bytes on ${this.ch.uuid}`);
    // Writes the printer confirms are slower but never dropped, so they are used when offered.
    // Otherwise small pieces with a pause, so the printer's buffer does not overflow.
    const confirmed = this.ch.properties.write;
    const size = confirmed ? 180 : 100;
    for (let i = 0; i < bytes.length; i += size) {
      const part = bytes.slice(i, i + size);
      if (confirmed) {
        await this.ch.writeValueWithResponse(part);
      } else {
        await this.ch.writeValueWithoutResponse(part);
        await sleepInWorker(30);
      }
    }
  },

  /** One 50x30 label, drawn about 46x27.5 mm like System Print, as a TSPL bitmap. */
  async print(canvas, copies) {
    const dotsPerMm = 8; // 203 dpi
    const offX = Math.max(0, Number(S.flashOffsetX) || 0);
    const offY = Math.max(0, Number(S.flashOffsetY) || 0);
    const pageW = Math.round((50 + offX) * dotsPerMm);
    const pageH = 30 * dotsPerMm;
    const widthBytes = Math.ceil(pageW / 8);
    const page = document.createElement('canvas');
    page.width = widthBytes * 8;
    page.height = pageH;
    const ctx = page.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, page.width, page.height);
    const w = 368;
    const h = Math.round(w * canvas.height / canvas.width);
    const x = Math.round(offX * dotsPerMm + (50 * dotsPerMm - w) / 2);
    const y = Math.round((1.2 + offY) * dotsPerMm);
    ctx.drawImage(canvas, x, y, w, Math.min(h, pageH - y));
    const pixels = ctx.getImageData(0, 0, page.width, page.height).data;
    const bits = new Uint8Array(widthBytes * pageH);
    const blackBit = S.flashInvert ? 1 : 0; // TSPL: 0 prints black. Some printers use 1.
    for (let row = 0; row < pageH; row++) {
      for (let byte = 0; byte < widthBytes; byte++) {
        let value = 0;
        for (let bit = 0; bit < 8; bit++) {
          const i = (row * page.width + byte * 8 + bit) * 4;
          const dark = pixels[i] * 0.3 + pixels[i + 1] * 0.59 + pixels[i + 2] * 0.11 < 128;
          if ((dark ? blackBit : 1 - blackBit) === 1) value |= 0x80 >> bit;
        }
        bits[row * widthBytes + byte] = value;
      }
    }
    const enc = new TextEncoder();
    // Without the gap sensor each label moves 33 mm (30 mm sticker + 3 mm gap), as on USB.
    const head = enc.encode([
      S.flashGapSensor ? `SIZE ${50 + offX} mm,30 mm` : `SIZE ${50 + offX} mm,33 mm`,
      S.flashGapSensor ? 'GAP 3 mm,0 mm' : 'GAP 0 mm,0 mm',
      `DIRECTION ${S.flashFlip ? 0 : 1},0`,
      'REFERENCE 0,0',
      'CLS',
      `BITMAP 0,0,${widthBytes},${pageH},0,`,
    ].join('\r\n'));
    const tail = enc.encode(`\r\nPRINT 1,${Math.max(1, copies | 0)}\r\n`);
    const all = new Uint8Array(head.length + bits.length + tail.length);
    all.set(head, 0);
    all.set(bits, head.length);
    all.set(tail, head.length + bits.length);
    await this.send(all);
    log('flash: label sent');
  },
};

/* ---------- Share to the printer's own app (phone and tablet, any brand) ---------- */
// Every label printer has its own phone app (NIIMBOT, FlashLabel, Phomemo…) that can print a picture.
// The label is handed to it through the phone's Share menu. Phones only open that menu on a tap,
// so each label waits for the seller to tap Send to printer app.
function shareLabel(canvas, job) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error('Could not make the label picture.')); return; }
      const safe = job.buyer.username.replace(/[^\w.-]+/g, '') || 'label';
      const file = new File([blob], `label-${safe}-${Date.now()}.png`, { type: 'image/png' });
      const panel = $('sharePanel');
      const copies = job.quantity > 1 ? ` · set ${job.quantity} copies in the printer app` : '';
      $('shareText').textContent = `Sticker for ${job.buyer.username} (${priceText(job.buyer.price)}) is ready${copies}`;
      const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
      $('shareMore').textContent = [queue.length ? `${plural(queue.length, 'more label')} waiting` : '', apple ? 'Printer app not in the list? Tap Save Image, then print the picture from the printer app.' : ''].filter(Boolean).join(' · ');
      const preview = $('sharePreview');
      preview.width = canvas.width;
      preview.height = canvas.height;
      preview.getContext('2d').drawImage(canvas, 0, 0);
      panel.hidden = false;
      $('toast').hidden = true; // The "Printing…" notice would cover the button.
      const finish = (fn) => {
        panel.hidden = true;
        $('shareSend').onclick = null;
        $('shareSkip').onclick = null;
        fn();
      };
      $('shareSend').onclick = async () => {
        const data = { files: [file] }; // Picture only: with a title, some iPhone apps get just the text.
        if (navigator.canShare?.(data)) {
          try {
            await navigator.share(data);
            finish(resolve);
          } catch (err) {
            // Closing the Share menu without picking an app leaves the label waiting.
            if (err?.name !== 'AbortError') finish(() => reject(new Error(err?.message || 'Share did not work.')));
          }
          return;
        }
        // No Share menu for pictures (an older browser): save the picture to print from the printer app.
        const link = el('a', { href: URL.createObjectURL(file), download: file.name });
        document.body.append(link);
        link.click();
        link.remove();
        toast('Label saved as a picture', 'Open your printer app and print it from Photos or Files.', 'info', 8000);
        finish(resolve);
      };
      $('shareSkip').onclick = () => finish(() => reject(new Error('Not sent to the printer app.')));
    }, 'image/png');
  });
}

/* ---------- print queue: one label at a time, in the order they were sent ---------- */

const queue = [];
let printing = false;
let failedJob = null;

function enqueue(job) {
  queue.push(job);
  pumpQueue();
}

async function pumpQueue() {
  if (printing || failedJob || !queue.length) return;
  const mode = S.printerConnectionMode;
  if (autoFromWindows()) {
    refreshWinPaper(); // In the background; the last reading decides, so two labels never start at once.
    if (winPaper.paper && !winPaper.size) {
      toast(`${plural(queue.length, 'sticker')} waiting: wrong paper on the default printer`, `Auto-Detect read "${winPaper.printer}": ${winPaper.paper.name || `${Math.round(winPaper.paper.width)} × ${Math.round(winPaper.paper.height)} mm`}. Make your 50×30 sticker printer the default in Windows, or pick 50 × 30 mm in Settings → Paper size.`, 'error', 12000);
      refresh();
      return;
    }
  }
  if (S.rollLoaded === 'shipping' && mode !== 'demo') {
    toast(`${plural(queue.length, 'sticker')} waiting: the shipping roll is in`, 'Load the 50×30 roll, then pick Live stickers in Settings → Printer → WHAT ARE YOU PRINTING NOW?. They print right away.', 'error', 10000);
    refresh();
    return;
  }
  if (mode === 'ble' && !printer.connected) {
    toast(`${plural(queue.length, 'label')} waiting for the printer`, 'Click Pair Niimbot. They will print once it connects.', 'info', 6000);
    refresh();
    return;
  }
  if (mode === 'flashble' && !flash.connected) {
    toast(`${plural(queue.length, 'label')} waiting for the printer`, 'Click Pair FlashLabel. They will print once it connects.', 'info', 6000);
    refresh();
    return;
  }
  const job = queue.shift();
  printing = true;
  const startedAt = performance.now();
  toast(`Printing ${job.buyer.username}…`, queue.length ? `${plural(queue.length, 'more label')} waiting` : '', 'info', 60000);
  refresh();
  try {
    const paper = activePaper();
    await waitForProof(job.buyer);
    const canvas = await Label.draw(job.buyer, S, { paper, dpi: printer.dpi(), thermal: true });
    const drawMs = performance.now() - startedAt;
    const tabHidden = document.hidden;
    let phases = null;
    if (mode === 'system') await systemPrint(canvas, job.quantity, paper);
    else if (mode === 'flashble') await flash.print(canvas, job.quantity);
    else if (mode === 'share') await shareLabel(canvas, job);
    else if (mode === 'demo') await new Promise((r) => setTimeout(r, 800));
    else phases = await printer.print(canvas, job.quantity);
    if (phases) {
      const sec = (ms) => (ms / 1000).toFixed(1);
      const perWrite = phases.packets ? Math.round(phases.writeMs / phases.packets) : 0;
      log(`timing: draw ${sec(drawMs)}s, start ${sec(phases.initMs)}s, send ${sec(phases.pageMs)}s (printer confirm ${sec(phases.confirmMs)}s of it), printer finish ${sec(phases.finishMs)}s, ${phases.packets} packets, ${phases.packets ? Math.round(phases.pageMs / phases.packets) : 0}ms per packet, write ${perWrite}ms each, pacing ${S.blePacingMs}ms, turbo ${S.bleTurbo ? 'on' : 'off'}, lighter ${S.fastLabel ? 'on' : 'off'}, ${phases.model} (${phases.task}), tab ${tabHidden ? 'hidden' : 'in front'}`);
    }
    printChime();
    if (!job.test) recordPrint(job);
    // Only a label that really printed adds its row, with the price it printed with, and only once.
    if (!job.test && mode !== 'demo' && job.buyer.sheetKey && !sheetWritten.has(job.buyer.sheetKey)) {
      sheetWritten.add(job.buyer.sheetKey);
      store('mymp_sheet_written', [...sheetWritten].slice(-500));
      queueSheetRow(job.buyer);
    }
    const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
    log(`printed ${job.buyer.username} in ${seconds}s`);
    toast(`${mode === 'demo' ? 'Demo: would print' : 'Printed'} ${plural(job.quantity, 'label')} in ${seconds} seconds`, `${job.buyer.username} · ${money(job.buyer.price)}`);
  } catch (err) {
    console.error(err);
    failedJob = { job, error: err?.message || String(err) };
    $('printBarText').textContent = `Printing stopped. ${job.buyer.username}: ${failedJob.error}`;
  }
  printing = false;
  refresh();
  pumpQueue();
}

$('printRetry').addEventListener('click', () => {
  const { job } = failedJob;
  failedJob = null;
  queue.unshift(job);
  refresh();
  pumpQueue();
});
$('printDiscard').addEventListener('click', () => {
  failedJob = null;
  refresh();
  pumpQueue();
});

function printBuyer(target, quantity) {
  if (!target) return;
  enqueue({ buyer: { ...target }, quantity: clampQty(quantity ?? target.quantity ?? S.labelQuantity) });
}

function recordPrint(job) {
  ledger.unshift({
    id: crypto.randomUUID(),
    username: job.buyer.username,
    displayName: job.buyer.displayName,
    comment: job.buyer.comment,
    price: job.buyer.price,
    platform: job.buyer.platform,
    quantity: job.quantity,
    printedAt: Label.formatDate(new Date(), 'full_date'),
    proofUrl: job.buyer.proofUrl || undefined,
    codPrice: job.buyer.pf ? job.buyer.codPrice : undefined,
    pfDiscount: job.buyer.pf ? (Number(job.buyer.pfDiscount) || 0) : undefined,
    at: Date.now(),
    pf: !!job.buyer.pf,
    reprint: !!job.reprint,
  });
  ledger = ledger.slice(0, 2000);
  saveLedger();
  renderLedger();
}

/* ---------- name and username to the daily tab ---------- */

// Saved on this laptop until Google confirms, so nothing is lost if the internet or the page drops.
let sheetOutbox = load('mymp_sheet_outbox', []);
// Rows still waiting that went to the calendar date's tab after midnight move back to the live day's tab.
{
  const now = new Date();
  const calendarTab = `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const liveTab = dailyTabName(now);
  if (calendarTab !== liveTab && sheetOutbox.some((r) => r.tab === calendarTab)) {
    sheetOutbox = sheetOutbox.map((r) => (r.tab === calendarTab ? { ...r, tab: liveTab } : r));
    store('mymp_sheet_outbox', sheetOutbox);
  }
}
// Labels whose row is already in the sheet, so printing the same buyer again adds nothing.
const sheetWritten = new Set(load('mymp_sheet_written', []));
let sheetSending = false;
let sheetLast = null;
let sheetError = '';
const SHEET_RETRY_MS = 30 * 1000;

/** Start of the live day: a live that runs past midnight stays on the same day (and tab) until the set hour, 6 AM by default. */
function liveDayStart(date = new Date()) {
  const hour = Math.min(12, Math.max(0, Number(S.liveDayStartHour) || 0));
  const d = new Date(date.getTime());
  if (d.getHours() < hour) d.setDate(d.getDate() - 1);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function dailyTabName(date = new Date()) {
  const override = S.sheetTabOverride.trim();
  if (override) return override;
  const d = liveDayStart(date);
  return `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function sheetPayment(printed) {
  const price = Number(printed.price) || 0;
  // A free item (ayuda, giveaway): MOP gets FREE, so the dashboard counts it as free, not unpaid.
  if (price <= 0) return { amount: 0, mop: 'FREE' };
  if (!printed.pf) return { amount: price };
  const off = Number(printed.pfDiscount) || 0;
  const regular = off > 0 ? Number(printed.codPrice) || price + off : price;
  // With Settings -> All PF, every item is PF, so MOP is left empty for the seller to fill (GCASH, COD…).
  // The invoice then treats every row as PF. In Auto, MOP gets PF so the invoice knows which ones.
  return { amount: regular, deduction: off > 0 ? off : 0, mop: S.payDefault === 'pf' ? '' : 'PF' };
}

function queueSheetRow(printed) {
  // A practice run never touches the real sheet.
  if (S.printerConnectionMode === 'demo') return;
  countPin(printed.username);
  if (!S.sheetWriteUrl.trim()) return;
  sheetOutbox.push({
    id: crypto.randomUUID(),
    tab: dailyTabName(),
    name: printed.displayName || Label.nameFromHandle(printed.username),
    username: printed.username.replace(/^@+/, ''),
    // Column H, with 1 in column G (TOTAL ITEM/S). A PF sticker with a discount sends the regular price
    // to H and the discount to DEDUCTION (J), so TOTAL (H + EARNING - DEDUCTION) is the PF price; MOP (L) gets PF.
    ...sheetPayment(printed),
  });
  store('mymp_sheet_outbox', sheetOutbox);
  renderSheetWrite();
  sendSheetRows();
}

/** The ID inside the Google Sheet link in Settings, or '' when there is none. */
function sheetId() {
  return S.sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? '';
}

async function sendSheetRows() {
  if (sheetSending || !sheetOutbox.length || !S.sheetWriteUrl.trim()) return;
  sheetSending = true;
  renderSheetWrite();
  while (sheetOutbox.length) {
    const row = sheetOutbox[0];
    let result;
    try {
      const response = await fetch('/api/sheet/append', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The sheet in Settings when it is sent, so a waiting label goes to the sheet now in use.
        body: JSON.stringify({ url: S.sheetWriteUrl, sheet: sheetId(), ...row }),
      });
      // Only a copy of the app from before this feature answers 404.
      result = response.status === 404
        ? { ok: false, error: 'The app window needs a restart. Close the start.bat window and open it again.' }
        : await response.json();
    } catch {
      result = { ok: false, error: 'Lost contact with the laptop app.' };
    }
    if (!result.ok) {
      if (result.error !== sheetError) toast('Not added to the daily tab yet', result.error, 'error', 8000);
      sheetError = result.error;
      break;
    }
    sheetError = '';
    sheetLast = { name: row.name, tab: result.tab, row: result.row };
    log(`sheet: ${row.username} added to ${result.tab} row ${result.row}`);
    if (sheetOutbox[0]?.id === row.id) sheetOutbox.shift();
    store('mymp_sheet_outbox', sheetOutbox);
    renderSheetWrite();
  }
  sheetSending = false;
  renderSheetWrite();
}

function renderSheetWrite() {
  const status = $('sheetWriteStatus');
  const waiting = sheetOutbox.length;
  $('sheetWriteActions').hidden = !waiting;
  status.className = sheetError ? 'amberText' : 'dim';
  if (!S.sheetWriteUrl.trim()) {
    status.textContent = waiting
      ? `${plural(waiting, 'label')} waiting. Add the script link in Settings.`
      : 'Not connected. Add the script link in Settings.';
  } else if (sheetError) {
    status.textContent = `${plural(waiting, 'label')} waiting. ${sheetError} Trying again every 30 seconds.`;
  } else if (sheetSending) {
    status.textContent = `Adding ${plural(waiting, 'label')}…`;
  } else if (sheetLast) {
    status.textContent = `Last added: ${sheetLast.name} to tab ${sheetLast.tab}, row ${sheetLast.row}`;
  } else {
    status.textContent = `Connected. Pinned buyers go to tab ${dailyTabName()}.`;
  }
}

$('sheetWriteRetry').addEventListener('click', sendSheetRows);
$('sheetWriteDiscard').addEventListener('click', () => {
  sheetOutbox = [];
  sheetError = '';
  store('mymp_sheet_outbox', sheetOutbox);
  renderSheetWrite();
});
for (const id of ['sheetWriteUrlInput', 'sheetTabInput']) {
  $(id).addEventListener('input', () => {
    sheetError = '';
    renderSheetWrite();
  });
}
$('sheetWriteUrlInput').addEventListener('change', sendSheetRows);

/* ---------- pinning ---------- */

function setBuyer(next, allowAuto) {
  buyer = { platform: S.platform, timestamp: Date.now(), status: 'detected', quantity: S.labelQuantity, ...next };
  if (allowAuto) buyer = applyPayDefault(buyer);
  buyer = attachProof(buyer);
  renderBuyer();
  if (!allowAuto || !S.autoPrint) return;
  if (S.autoPrintMode === 'instant') printBuyer(buyer);
  else openPreview(S.autoPrintMode === 'countdown_3s');
}

/**
 * Word prices. When they are on, numbers in a comment are item codes ("code 1 mine 1"), so the
 * price comes from the word in Settings -> Prices, such as "mine=129, lock=149, grab=99,
 * autolock=159". Longer words are checked first, so "autolock" (or "auto lock") is not read as
 * "lock", and "locked" counts as "lock". "L1", "G1", "A1" (first letter plus
 * the seller's code) and "lock1", "grab1" also work. A comment with none of the words gets the mine price. When they are
 * off, the price is read from the comment's number as before.
 */
function wordPriceList() {
  return String(S.wordPrices || '').split(/[,;\n]+/)
    .map((pair) => pair.split(/[=:]/).map((part) => part.trim()))
    .filter(([word, price]) => word && Number(price) > 0)
    .map(([word, price]) => ({ word: word.toLowerCase(), price: Number(price) }))
    .sort((a, b) => b.word.length - a.word.length);
}
const wordPattern = (word) => new RegExp(`(?:^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*').replace(/^auto(?=\w)/, 'auto\\s*')}(?:ed)?(?![a-z])`, 'i');
function commentWord(text) {
  return wordPriceList().filter(({ word }) => word.length > 1).find(({ word }) => wordPattern(word).test(text)) ?? null;
}
// Letter codes: the first letter of a word plus the seller's code, such as "L1" or "L 12" for
// lock, "G1" for grab, "A1" for autolock, "M1" for mine. Not "XL1" or a size "L" alone.
// Whole words with the code joined on, such as "lock1" or "grab1", are matched by the words.
// The letter may also come right after the code, such as "1L" or "12G" (no space, so "mine 1 L"
// for size Large stays a mine).
const LETTER_CODE = /(?:^|[^a-z0-9])(?:([a-z])[\s.\-_:#]*\d{1,4}(?![a-z])|\d{1,4}[.\-_]?([a-z])(?![a-z0-9]))/i;
const LOCK_CODE = /(?:^|[^a-z0-9])(?:[lgam][\s.\-_:#]*\d{1,4}(?![a-z])|\d{1,4}[.\-_]?[lgam](?![a-z0-9]))/i; // Beeps for L1, G1, A1, M1 only.
function letterCodeWord(text, list) {
  const m = text.match(LETTER_CODE);
  const letter = (m?.[1] ?? m?.[2])?.toLowerCase();
  if (!letter) return null;
  // A one-letter entry such as "a=159" decides; otherwise the longest word starting with it.
  return list.find(({ word }) => word === letter) ?? list.find(({ word }) => word.startsWith(letter)) ?? null;
}
/**
 * Code = price mode: BASE is blank and at least one add-on (+) box is filled. The number in the
 * comment is the item's price, and lock, grab or auto lock add their add-on to it.
 * "180 mine" or "180" = 180, "180 lock", "L180", "180L" or "lak 180" = 180 + lock,
 * "180 grab", "G180" = 180 + grab, "180 auto lock", "A180" = 180 + auto lock.
 */
function codePriceMode() {
  return false; // retired: LOCK, GRAB and AUTO LOCK are final prices now, not add-ons to the number in the comment
}
function codePrice(text) {
  const t = String(text || '').toLowerCase();
  const m = t.match(/(?:^|[^0-9])(\d{2,5})(?![0-9])/);
  if (!m) return null;
  const base = Number(m[1]);
  const kind = (letter, words) => new RegExp(`(?:^|[^a-z])(?:${words})(?![a-z])|(?:^|[^a-z0-9])${letter}\\s*\\d{2,5}(?![0-9])|\\d{2,5}${letter}(?![a-z0-9])`).test(t);
  const add = (v) => base + (Number(v) || 0);
  if (kind('a', 'auto\\s*lock(?:ed)?')) return add(S.addAuto);
  if (kind('g', 'grab(?:bed)?')) return add(S.addGrab);
  if (kind('l', 'lock(?:ed)?|lak')) return add(S.addLock);
  return base;
}

function commentPrice(text, fallback) {
  if (codePriceMode()) return codePrice(text) || fallback;
  if (!S.fixedPrices) return Label.priceFrom(text, fallback);
  const list = wordPriceList();
  const word = commentWord(text);
  const code = letterCodeWord(text, list);
  // "L1 mine" is still a lock: a letter code wins over the plain word mine.
  const match = (word && word.word !== 'mine' ? word : null) ?? code ?? word
    ?? list.find(({ word: w }) => w === 'mine');
  return match?.price || fallback;
}

/* ---------- PF (Payment First) ---------- */

/** "PF" or "payment first" in a comment, not inside another word. */
const isPfComment = (text) => /(?:^|[^a-z])(?:pf|payment\s*first)(?![a-z])/i.test(String(text || ''));

/** The PF discount for an item price from Settings: exact prices first, then ranges such as 200-299 or 300+. */
function pfDiscount(price) {
  const p = Number(price) || 0;
  if (!p) return 0;
  // Just one number, such as "20": the same discount for every PF item.
  const flat = String(S.pfDiscounts || '').trim();
  if (/^\d+$/.test(flat)) return Number(flat);
  const rules = String(S.pfDiscounts || '').split(/[,;\n]+/).map((r) => r.trim()).filter(Boolean)
    .map((r) => r.split('=').map((x) => x.trim()))
    .filter(([range, off]) => range && Number(off) > 0);
  for (const [range, off] of rules) if (/^\d+$/.test(range) && Number(range) === p) return Number(off);
  for (const [range, off] of rules) {
    let m = range.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m && p >= Number(m[1]) && p <= Number(m[2])) return Number(off);
    m = range.match(/^(\d+)\s*\+$/);
    if (m && p >= Number(m[1])) return Number(off);
    if (/^(all|any|\*)$/i.test(range)) return Number(off);
  }
  return 0;
}

/** Turns a COD price into the PF price when the comment says PF and a discount is set for that price. */
function applyPf(target, text) {
  if (!isPfComment(text)) return target;
  // PF after the code ("180 PF", "L180 PF") always gets the PF tag; the discount comes off only when one is set.
  const off = pfDiscount(target.price);
  const use = off && off < target.price ? off : 0;
  return { ...target, pf: true, cod: false, codPrice: target.price, pfDiscount: use, price: target.price - use };
}

function renderPfResult() {
  const node = $('pfResult');
  if (!node) return;
  const cur = S.currencySymbol || '₱';
  const samples = [150, 180, 250, 350].map((p) => [p, pfDiscount(p)]).filter(([, off]) => off);
  node.textContent = samples.length
    ? `Example: ${samples.map(([p, off]) => `${cur}${p} → PF ${cur}${p - off}`).join(' · ')}. A comment with "PF" prints the PF price with a PF tag.`
    : 'A comment with "PF" gets this discount automatically.';
}

function pinComment(comment) {
  const pinned = {
    username: comment.username,
    displayName: comment.displayName || Label.nameFromHandle(comment.username),
    comment: comment.message,
    price: commentPrice(comment.message, buyer?.price ?? 280),
    platform: comment.platform,
  };
  Object.assign(pinned, applyPf(pinned, comment.message));
  // Pretend comments never go to the sheet.
  const real = !/(^|:)sim_/.test(String(comment.id));
  const key = `pin:${comment.id}`;
  // Auto-Print ON with Instant prints on every PIN click, so PIN clicked twice on the same comment
  // within 4 seconds is a double click: no second sticker. Other print modes are not changed.
  const instant = S.autoPrint && S.autoPrintMode === 'instant';
  if (instant && real && buyer?.sheetKey === key && Date.now() - (Number(buyer.timestamp) || 0) < 4000) {
    toast('Already pinned', `${comment.displayName || comment.username}: one sticker only. Click PIN again after 4 seconds for another.`, 'info', 3000);
    return;
  }
  // Every sticker of this comment carries its key; the first one that prints writes the row (name,
  // username, 1 item, price) and the others add nothing, so the row is never lost and never doubled.
  if (real) pinned.sheetKey = key;
  comments = comments.map((c) => ({ ...c, isPinned: c.id === comment.id, sheetAdded: c.sheetAdded || (real && c.id === comment.id) }));
  setBuyer(pinned, true);
  renderFeed();
}

function pinPasted(text) {
  const parsed = Label.parseComment(text.trim(), S.platform, buyer?.price ?? 280);
  const isFb = S.platform === 'facebook';
  const name = parsed.displayName && parsed.displayName !== 'Buyer' ? parsed.displayName : Label.nameFromHandle(parsed.username);
  const username = isFb ? name : parsed.username;
  const entry = { id: `paste_${Date.now()}`, username, displayName: name, platform: S.platform, message: parsed.comment, timestamp: timeNow(), isPinned: true };
  comments = [entry, ...comments.map((c) => ({ ...c, isPinned: false }))].slice(0, 100);
  renderFeed();
  parsed.price = commentPrice(parsed.comment, parsed.price);
  const pinned = applyPf({ username, displayName: name, comment: parsed.comment, price: parsed.price, platform: S.platform, sheetKey: `pin:${entry.id}` }, parsed.comment);
  setBuyer(pinned, true);
  toast(`📌 Auto-Detected: ${name}${isFb ? '' : ` (${parsed.username})`} · ${pinned.pf ? 'PF ' : ''}${money(pinned.price)}`, `Comment: "${parsed.comment}" · Ready to print`);
}

async function pasteFromClipboard() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { /* Permission refused: use the box instead. */ }
  if (text.trim()) pinPasted(text);
  else {
    openManual();
    toast('Paste Pinned Comment', 'Paste the copied TikTok or FB comment into the box to auto-detect.', 'info');
  }
}

/* ---------- incoming comments ---------- */

const seenEvents = new Set();

function receiveComment(event) {
  const key = `${event.platform}:${event.id}`;
  if (seenEvents.has(key)) return;
  seenEvents.add(key);
  if (seenEvents.size > 5000) seenEvents.delete(seenEvents.values().next().value);

  const comment = {
    id: key,
    username: event.username || 'Live Viewer',
    displayName: event.displayName || '',
    platform: event.platform,
    platformUserId: event.platformUserId,
    message: event.message,
    timestamp: timeNow(),
    isPinned: false,
  };
  comments = [comment, ...comments].slice(0, 100);
  renderFeed();
  log(`${event.platform} ${comment.username}: ${comment.message}`);
  if (/\b(?:mine|kuha|avail\w*|get|lock(?:ed)?|lak|lok|lck|lk|grab(?:bed)?|grb|auto(?:\s*lock)?|al)\b/i.test(comment.message) || (S.fixedPrices && (commentWord(comment.message) || LOCK_CODE.test(comment.message)))) beep();
  if (event.platform === 'tiktok') {
    checkWatchlists(comment, event.id);
    watchArrival(comment, 'comment');
  }
}

function receivePin(event) {
  const key = `pin:${event.id}`;
  if (seenEvents.has(key)) return;
  seenEvents.add(key);
  log(`pin ${event.username}: ${event.message}`);
  // The exact comment pinned: by its message ID when the laptop app sends it. A buyer who writes the
  // same words again ("mine", "G.25") is a new comment and gets its own row in the sheet, even when
  // that comment never showed in the feed. Pinning the very same comment again still adds nothing.
  const same = (c) => c.username === event.username && c.message === event.message;
  // Feed comments are keyed "tiktok:<message ID>".
  const chatKey = event.msgId ? `${event.platform}:${event.msgId}` : '';
  const existing = chatKey
    ? comments.find((c) => c.id === chatKey)
    : comments.find((c) => same(c) && !c.sheetAdded) ?? comments.find(same);
  if (existing) { pinComment(existing); return; }
  if (chatKey) seenEvents.add(chatKey); // the comment arriving late in the feed is not added twice
  const comment = {
    id: chatKey || key, username: event.username, displayName: event.displayName, platform: event.platform, message: event.message, timestamp: timeNow(), isPinned: true,
  };
  comments = [comment, ...comments].slice(0, 100);
  pinComment(comment);
  toast(`📌 Pinned: ${event.displayName || event.username}`, `"${event.message}"`);
}

/* ---------- JJ miners and return-to-sender ---------- */

const processedMines = new Set();

/* A JJ or RTS buyer joins the live or writes any comment: one alert per buyer per app start
   (a "mine" comment still alerts every time, in checkWatchlists). */
const arrivedWatch = new Set();
function watchArrival(event, how) {
  const key = handleKey(event.username);
  if (!key || arrivedWatch.has(key)) return;
  const miner = jj.settings.alertsEnabled ? jj.miners[key] : null;
  const returned = jj.settings.returnAlertsEnabled ? jj.returns[key] : null;
  if (!miner && !returned) return;
  arrivedWatch.add(key);
  const name = event.displayName || event.username;
  const joined = how === 'join';
  const title = `${miner ? 'JJ' : 'RTS'} ${joined ? 'JOINED THE LIVE' : 'COMMENTED'}!`;
  const lines = [`${name} (${event.username})`];
  if (miner) lines.push(`Dating JJ: ${miner.count}`);
  if (returned) lines.push(reasonText(returned));
  if (!joined && event.message) lines.push(`Comment: "${event.message}"`);
  (miner ? jj.minerAlerts : jj.returnAlerts).unshift({ id: crypto.randomUUID(), username: event.username, displayName: name, item: joined ? 'joined the live' : event.message, previous: miner?.count, text: returned ? reasonText(returned) : undefined, at: Date.now() });
  jj.minerAlerts = jj.minerAlerts.slice(0, 30);
  jj.returnAlerts = jj.returnAlerts.slice(0, 30);
  toast(`🚨 ${title}`, lines.slice(1).join(' · '), returned && !miner ? 'error' : 'success', 15000);
  jjPopup(title, lines, miner ? '#d11a2a' : '#c25a00');
  const spokenName = speakableName(name) || speakableName(event.username);
  if ((miner && jj.settings.soundEnabled) || (returned && jj.settings.returnSoundEnabled)) {
    sayAlert(joined ? spokenPhrase('joinPhrase', { name: spokenName, type: miner ? 'J J' : 'R T S' }) : (miner ? spokenPhrase('jjPhrase', { name: spokenName }) : spokenPhrase('rtsPhrase', { name: spokenName })));
  }
  saveJj();
  renderJj();
}

/** A big red box in the middle of the screen, so a JJ buyer is not missed during a live. */
// Windows notifications need the seller's OK once; asked on the first click anywhere on the page.
document.addEventListener('click', () => {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
}, { once: true });
const plainTitle = document.title;

function jjPopup(title, lines, color = '#d11a2a') {
  document.getElementById('jjPopup')?.remove();
  // The seller may be looking at TikTok or another window: show a Windows notification and mark the tab too.
  document.title = `🚨 ${title} ${lines[0] || ''}`;
  if ('Notification' in window && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
    try {
      const note = new Notification(`🚨 ${title}`, { body: lines.join('\n'), requireInteraction: true, tag: 'jj-alert' });
      note.onclick = () => { window.focus(); note.close(); };
    } catch { /* Notifications blocked: the pop-up below still shows. */ }
  }
  const close = () => { box.remove(); document.title = plainTitle; };
  const box = el('div', {
    id: 'jjPopup',
    style: 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55)',
    onclick: (e) => { if (e.target === box) close(); },
  },
    el('div', { style: `background:${color};color:#fff;border-radius:18px;padding:28px 36px;max-width:560px;width:90%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.5);font-family:inherit` },
      el('div', { style: 'font-size:56px;line-height:1' }, '🚨'),
      el('div', { style: 'font-size:30px;font-weight:900;margin:10px 0 8px' }, title),
      ...lines.map((line) => el('div', { style: 'font-size:18px;font-weight:600;margin:4px 0;word-break:break-word' }, line)),
      el('button', { style: 'margin-top:18px;background:#fff;color:#111;border:0;border-radius:10px;padding:10px 28px;font-size:18px;font-weight:800;cursor:pointer', onclick: close }, 'OK'),
    ));
  document.body.append(box);
}

function checkWatchlists(comment, eventId) {
  // In code = price mode a comment that is just a price ("180") is a mine too.
  const isMine = Label.MINE_STRICT.test(comment.message) || (codePriceMode() && Boolean(codePrice(comment.message)));
  if (!isMine) return;
  if (processedMines.has(eventId)) return;
  processedMines.add(eventId);

  const key = handleKey(comment.username);
  const item = comment.message;
  if (jj.miners[key] || jj.returns[key]) arrivedWatch.add(key); // the mine alert below covers their arrival
  const name = comment.displayName || comment.username;
  const miner = jj.miners[key];
  if (miner) {
    const previous = miner.count;
    miner.count += 1;
    miner.displayName = name;
    jj.minerAlerts.unshift({ id: crypto.randomUUID(), username: comment.username, displayName: name, item, previous, at: Date.now() });
    jj.minerAlerts = jj.minerAlerts.slice(0, 30);
    if (jj.settings.alertsEnabled) {
      const spokenName = speakableName(name) || speakableName(comment.username);
      toast(`🚨 ${jjAlertText(spokenName)}`, `${comment.username} · ${item} · Previous JJ mines: ${previous}`, 'success', 12000);
      jjPopup('JJ MINER!', [`${name} (${comment.username})`, `Comment: "${item}"`, `Dating JJ: ${previous}`]);
      if (jj.settings.soundEnabled) sayAlert(spokenPhrase('jjPhrase', { name: spokenName }));
    }
  }
  const returned = jj.returns[key];
  if (returned) {
    jj.returnAlerts.unshift({ id: crypto.randomUUID(), username: comment.username, displayName: name, item, text: reasonText(returned), at: Date.now() });
    jj.returnAlerts = jj.returnAlerts.slice(0, 30);
    if (jj.settings.returnAlertsEnabled) {
      const spokenName = speakableName(name) || speakableName(comment.username);
      toast(`⚠️ ${rtsAlertText(spokenName)}`, `${comment.username} · ${reasonText(returned)} · ${item}`, 'error', 15000);
      jjPopup('RTS BUYER!', [`${name} (${comment.username})`, reasonText(returned), `Comment: "${item}"`], '#c25a00');
      if (jj.settings.returnSoundEnabled) sayAlert(spokenPhrase('rtsPhrase', { name: spokenName }));
    }
  }
  if (!(miner && jj.settings.alertsEnabled) && !(returned && jj.settings.returnAlertsEnabled)) minerPopup(comment);
  const newMinerAlerted = !miner && !returned && countNewMine(key, comment.username, name, item);
  if (miner || returned || newMinerAlerted) {
    saveJj();
    renderJj();
  }
}

/* ---------- new buyers who mine a lot ---------- */

// Pins today per buyer (each pin is one row in the daily tab). Kept across a restart, started over each day.
let todaysPins = load('mymp_pin_counts', { day: '', pins: {}, alerted: {} });

function todaysPinCounts() {
  const day = dailyTabName();
  if (todaysPins.day !== day) todaysPins = { day, pins: {}, alerted: {} };
  return todaysPins;
}

// Rows per username in today's tab, so earlier pins, a restart or rows typed by hand still count.
let sheetDayCounts = { tab: '', counts: {} };
const DAY_COUNTS_MS = 60 * 1000;

async function refreshDayCounts() {
  const id = sheetId();
  if (!id) return;
  const tab = dailyTabName();
  try {
    const response = await fetch(`/api/sheet/daycounts?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
    if (!response.ok) return;
    const data = await response.json();
    if (data.tab === dailyTabName()) sheetDayCounts = { tab: data.tab, counts: data.counts ?? {} };
  } catch {
    // Offline: the pins counted on this laptop still work.
  }
}

/** Times this buyer was pinned today: the larger of this laptop's count and the rows in today's tab. */
function pinsToday(key) {
  const local = todaysPinCounts().pins[key] ?? 0;
  const inSheet = sheetDayCounts.tab === dailyTabName() ? sheetDayCounts.counts[key] ?? 0 : 0;
  return Math.max(local, inSheet);
}

function countPin(username) {
  const today = todaysPinCounts();
  const key = handleKey(username);
  today.pins[key] = (today.pins[key] ?? 0) + 1;
  store('mymp_pin_counts', today);
}

/**
 * A buyer on neither list who was already pinned and printed 3 times today mines again.
 * Returns true when it set off the alert.
 */
function countNewMine(key, username, name, item) {
  const today = todaysPinCounts();
  const pins = pinsToday(key);
  // Alert on this mine number: the 3rd mine means 2 earlier pins today.
  const alertAt = Math.max(2, Math.round(Number(jj.settings.newMinerAlertAt) || 3));
  const threshold = alertAt - 1;
  // Once per buyer per day, so their 5th and 6th mines do not repeat it.
  const alert = jj.settings.newMinerAlertsEnabled && pins >= threshold && !today.alerted[key];
  if (!alert) return false;
  today.alerted[key] = true;
  store('mymp_pin_counts', today);
  const mineNumber = pins + 1;
  jj.minerAlerts.unshift({ id: crypto.randomUUID(), username, displayName: name, item, newCount: pins, at: Date.now() });
  jj.minerAlerts = jj.minerAlerts.slice(0, 30);
  const spokenName = speakableName(name) || speakableName(username);
  toast(`🆕 Mine #${mineNumber}: already pinned ${pins} times today`, `${name} (${username}) · ${item}`, 'error', 15000);
  jjPopup(`MINE #${mineNumber} TODAY`, [`${name} (${username})`, `Comment: "${item}"`, `Already pinned ${pins} times today`], '#b8860b');
  if (jj.settings.soundEnabled) sayAlert(spokenPhrase('newMinerPhrase', { name: spokenName, number: mineNumber }));
  return true;
}

function reasonText(entry) {
  if (entry.text) return entry.text;
  if (entry.reason === 'sheet') {
    const { count, amount } = entry.sheet ?? { count: 1, amount: 0 };
    return `RTS in your sheet: ${plural(count, 'time')}${amount ? `, ${money(amount.toLocaleString())}` : ''}`;
  }
  return RETURN_REASONS[entry.reason] ?? (entry.note || 'Other return-to-sender reason');
}

/* The sheet's part of each count is tracked apart, so a re-sync replaces it instead of adding to it. */
function applySheetLists({ jj: sheetJj, rts: sheetRts }) {
  for (const miner of Object.values(jj.miners)) {
    miner.count -= miner.sheetCount || 0;
    miner.sheetCount = 0;
  }
  for (const person of sheetJj) {
    const key = handleKey(person.username);
    const miner = jj.miners[key] ?? { username: sheetHandle(person.username), displayName: '', count: 0, fromSheet: true };
    miner.sheetCount = person.count;
    miner.count += person.count;
    miner.displayName = miner.displayName || person.name;
    jj.miners[key] = miner;
  }
  for (const [key, miner] of Object.entries(jj.miners)) {
    if (miner.fromSheet && !miner.manual && !miner.sheetCount) delete jj.miners[key];
  }

  for (const entry of Object.values(jj.returns)) delete entry.sheet;
  for (const person of sheetRts) {
    const key = handleKey(person.username);
    const entry = jj.returns[key] ?? { username: sheetHandle(person.username), reason: 'sheet', fromSheet: true };
    entry.sheet = { count: person.count, amount: person.amount, date: person.date };
    jj.returns[key] = entry;
  }
  for (const [key, entry] of Object.entries(jj.returns)) {
    if (entry.fromSheet && !entry.sheet) delete jj.returns[key];
  }
}

const sheetHandle = (username) => (/^[a-zA-Z0-9._]+$/.test(username) ? `@${username}` : username);

const SHEET_SYNC_MS = 5 * 60 * 1000;
let sheetSyncing = false;

async function syncSheet() {
  const id = S.sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? '';
  if (!S.sheetUrl.trim()) {
    $('sheetStatus').textContent = 'Not connected. Add the link in Settings.';
    return;
  }
  if (sheetSyncing) return;
  sheetSyncing = true;
  $('sheetSyncBtn').disabled = true;
  $('sheetStatus').textContent = 'Syncing…';
  $('sheetStatus').className = 'dim';
  try {
    // The month's daily tabs too, so a buyer marked JJ or RTS in a daily tab is remembered.
    const response = await fetch(`/api/sheet/watchlists?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(monthTabs().join(','))}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    applySheetLists(data);
    saveJj();
    renderJj();
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('sheetStatus').textContent = `${plural(data.jj.length, 'JJ name')}, ${plural(data.rts.length, 'RTS name')}${data.fromDaily ? ` (JJ / RTS tabs + ${plural(data.fromDaily.tabs.length, 'daily tab')} this month)` : ''} · last synced ${time} · updates every 5 minutes`;
    log(`sheet synced: ${data.jj.length} JJ, ${data.rts.length} RTS`);
  } catch (err) {
    $('sheetStatus').textContent = `${err.message} Your saved lists are still in use.`;
    $('sheetStatus').className = 'amberText';
  }
  sheetSyncing = false;
  $('sheetSyncBtn').disabled = false;
}

$('sheetSyncBtn').addEventListener('click', syncSheet);
$('sheetUrlInput').addEventListener('change', syncSheet);
$('sheetUrlInput').addEventListener('change', refreshDayCounts);

$('jjForm').addEventListener('submit', (event) => {
  event.preventDefault();
  for (const line of $('jjInput').value.split(/\r?\n/)) {
    const [name, count] = line.split('=');
    const key = handleKey(name);
    if (!/^[a-z0-9._]{2,24}$/.test(key)) continue;
    const prior = Math.max(0, parseInt(count, 10) || 0);
    jj.miners[key] = {
      ...jj.miners[key],
      username: `@${key}`,
      displayName: jj.miners[key]?.displayName ?? '',
      count: Math.max(prior, jj.miners[key]?.count ?? 0),
      manual: true,
    };
  }
  $('jjInput').value = '';
  saveJj();
  renderJj();
});

$('rtsReason').addEventListener('change', () => { $('rtsNote').hidden = $('rtsReason').value !== 'other'; });

$('rtsForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const key = handleKey($('rtsUser').value);
  if (!/^[a-z0-9._]{2,24}$/.test(key)) {
    toast('Check the username', 'Enter a TikTok username, such as @buyer_name.', 'error');
    return;
  }
  jj.returns[key] = { ...jj.returns[key], username: `@${key}`, reason: $('rtsReason').value, note: $('rtsNote').value.trim(), addedAt: Date.now(), fromSheet: false };
  $('rtsUser').value = '';
  $('rtsNote').value = '';
  saveJj();
  renderJj();
});

$('jjTest').addEventListener('click', () => {
  audioContext();
  fillJjVoices();
  sayAlert(spokenPhrase('jjPhrase', { name: 'Maria' }));
  { const v = alertVoice(); toast('Alert voice', v ? `${v.name} (${v.lang})` : 'Default English voice. For a Filipino voice, open the app in Microsoft Edge.', v && /^(fil|tl)/i.test(v.lang) ? 'success' : 'info', 10000); }
  sayAlert(spokenPhrase('rtsPhrase', { name: 'Maria' }));
});

function entryRow(main, sub, onRemove) {
  const row = el('li', {}, el('div', { class: 'grow1' }, el('b', { text: main }), sub ? el('div', { class: 'dim tiny', text: sub }) : null));
  if (onRemove) row.append(el('button', { class: 'mini quiet', text: 'Remove', onclick: onRemove }));
  return row;
}

function renderList(id, rows, emptyText) {
  $(id).replaceChildren(...(rows.length ? rows : [el('li', { class: 'dim tiny', text: emptyText })]));
}

function renderJj() {
  const miners = Object.entries(jj.miners);
  const returns = Object.entries(jj.returns);
  $('jjCount').textContent = miners.length;
  $('rtsCount').textContent = returns.length;
  // Names from the sheet have no Remove button: the next sync would only bring them back.
  renderList('jjList', miners.map(([key, m]) => entryRow(
    m.displayName && handleKey(m.displayName) !== key ? `${m.username} (${m.displayName})` : m.username,
    `Previous JJ mines: ${m.count}${m.sheetCount ? ' · from sheet' : ''}`,
    m.sheetCount ? null : () => {
      delete jj.miners[key];
      saveJj();
      renderJj();
    },
  )), 'Add known JJ miner TikTok usernames to enable returning-miner alerts.');
  renderList('rtsList', returns.map(([key, r]) => entryRow(
    r.username,
    reasonText(r) + (r.sheet && r.reason !== 'sheet' ? ` · also in sheet: ${plural(r.sheet.count, 'time')}` : ''),
    r.sheet ? null : () => {
      delete jj.returns[key];
      saveJj();
      renderJj();
    },
  )), 'No return-to-sender customers saved yet.');
  // JJ buyers and new buyers who mine a lot today are different alerts, so they get separate lists.
  const alertTime = (a) => new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  renderList('jjAlerts', jj.minerAlerts.filter((a) => !a.newCount).map((a) => entryRow(`${a.displayName} (${a.username})`, `${a.item} · Previous JJ mines: ${a.previous} · ${alertTime(a)}`)), 'JJ buyers who mine again will appear here.');
  renderList('newMinerAlerts', jj.minerAlerts.filter((a) => a.newCount).map((a) => entryRow(`🆕 ${a.displayName} (${a.username})`, `${a.item} · Mine #${a.newCount + 1} today (not a JJ) · ${alertTime(a)}`)), 'New buyers who reach the mine number today will appear here.');
  renderList('rtsAlerts', jj.returnAlerts.map((a) => entryRow(`${a.displayName} (${a.username})`, `${reasonText(a)} · ${a.item} · ${new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`)), 'A watchlist match will appear here when the customer mines during TikTok LIVE.');
  for (const input of $$('[data-jj]')) {
    if (input.type === 'checkbox') input.checked = Boolean(jj.settings[input.dataset.jj]);
    else input.value = jj.settings[input.dataset.jj];
  }
}

/* Alert voice (any voice the browser has) and the words the app says. */
function fillJjVoices() {
  const select = $('jjVoice');
  if (!select || !('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices().slice();
  const rank = (v) => (/^(fil|tl)\b/i.test(v.lang) ? 0 : /^(id|in|ms)\b/i.test(v.lang) ? 1 : /^en\b/i.test(v.lang) ? 2 : 3);
  voices.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const key = voices.map((v) => v.name).join('|');
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.replaceChildren(el('option', { value: '', text: 'Auto (Filipino voice first)' }), ...voices.map((v) => el('option', { value: v.name, text: `${v.name} (${v.lang})` })));
  }
  select.value = voices.some((v) => v.name === jj.settings.voiceName) ? jj.settings.voiceName : '';
  const filipino = voices.some((v) => /^(fil|tl)\b/i.test(v.lang));
  $('jjVoiceNote').textContent = !voices.length ? 'No voices found yet. Wait a moment, then click Enable / test alert sounds.' : filipino ? 'A Filipino voice is available.' : 'No Filipino voice found in this browser. Use Microsoft Edge with internet, or pick another voice.';
}
if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', fillJjVoices);
$('jjVoice').addEventListener('change', () => {
  jj.settings.voiceName = $('jjVoice').value;
  saveJj();
  sayAlert(spokenPhrase('jjPhrase', { name: 'Maria' })); // hear the voice right away
});
for (const input of $$('[data-jjtext]')) {
  input.value = jj.settings[input.dataset.jjtext] || '';
  input.addEventListener('input', () => { jj.settings[input.dataset.jjtext] = input.value; saveJj(); });
}
fillJjVoices();

for (const input of $$('[data-jj]')) {
  input.addEventListener('input', () => {
    jj.settings[input.dataset.jj] = input.type === 'checkbox' ? input.checked : Number(input.value);
    saveJj();
  });
}

/* ---------- rendering ---------- */

/** The printer the sticker goes to, as shown on the print button. Empty when not known yet. */
function printerLabel() {
  const mode = S.printerConnectionMode;
  if (mode === 'ble') return 'NIIMBOT';
  if (mode === 'flashble') return 'FLASH LABEL';
  if (mode === 'share') return '';
  if (mode !== 'system') return '';
  if (window.PHONE_APP) return '';
  const name = winPaper.printer || ''; // The default Windows printer.
  return /y41|flash\s*label/i.test(name) ? 'FLASH LABEL' : name.toUpperCase();
}

/** ₱150, or FREE for a ₱0 item. */
const priceText = (price) => (Number(price) > 0 ? money(price) : 'FREE');

function renderPrintBtn() {
  const parts = ['PRINT', printerLabel(), 'STICKER'];
  if (S.printerConnectionMode === 'demo') parts.push('- DEMO');
  if (buyer) parts.push(`(${priceText(buyer.price)})`);
  $('printBtnText').textContent = parts.filter(Boolean).join(' ');
}

/* ---------- Old or new miner ---------- */
// Every buyer who mined before, from the daily tabs of every month and the sales history (June 2026 on).
// The pinned buyer gets a tag: NEW MINER (never mined before today), OLD MINER (mined in 1-4 earlier lives)
// or SUKI (5 or more earlier lives). Read when the app opens and every 15 minutes.
const MINERS = { buyers: null, at: 0, loading: false };
async function loadMiners() {
  if (MINERS.loading || typeof salesMonthsParam !== 'function') return;
  MINERS.loading = true;
  try {
    const r = await fetch(`/api/sheet/buyers?months=${encodeURIComponent(salesMonthsParam())}`);
    const data = await r.json();
    if (r.ok && data.buyers) { MINERS.buyers = data.buyers; MINERS.at = Date.now(); renderBuyer(); }
  } catch { /* tried again later */ }
  MINERS.loading = false;
}
setTimeout(loadMiners, 8000);
setInterval(loadMiners, 15 * 60e3);
/** The earlier lives (not today's) of a buyer, by username or else by name; null while the list is not read yet. */
function minerHistory(b) {
  if (!MINERS.buyers || !b) return null;
  const today = liveTabFor(new Date());
  const hit = MINERS.buyers[`@${String(b.username || '').replace(/^@+/, '').toLowerCase()}`]
    || MINERS.buyers[`name:${String(b.displayName || '').trim().toLowerCase()}`];
  if (!hit) return { lives: 0, items: 0, amount: 0 };
  return { lives: hit.tabs.filter((t) => t !== today).length, items: hit.items, amount: hit.amount, paidItems: hit.paidItems, jj: hit.jj };
}
/** NEW MINER / OLD MINER / SUKI for a buyer, as { kind, text, title, cls }; null while the list is not read yet. */
function minerKind(b) {
  const h = minerHistory(b);
  if (!h) return null;
  const kind = h.lives >= 5 ? 'SUKI' : h.lives >= 1 ? 'OLD MINER' : 'NEW MINER';
  return {
    kind,
    cls: kind === 'NEW MINER' ? 'amber' : kind === 'SUKI' ? 'green' : 'cyan',
    text: kind === 'NEW MINER' ? 'NEW MINER' : `${kind} · ${h.lives} live · ${h.items} items${h.jj ? ` · JJ ${h.jj}` : ''}`,
    short: kind === 'NEW MINER' ? '🆕 NEW MINER' : `${kind === 'SUKI' ? '⭐ SUKI' : '↺ OLD MINER'} · ${h.lives} live${h.jj ? ` · JJ ${h.jj}` : ''}`,
    title: kind === 'NEW MINER' ? 'First time to mine (not in any daily tab since June 2026)'
      : `Mined in ${h.lives} earlier live${h.lives === 1 ? '' : 's'}: ${h.items} items, ${money(Math.round(h.amount).toLocaleString())} in total${h.jj ? `, ${h.jj} JJ` : ''}`,
  };
}
/* First mine of a buyer today: pop up NEW MINER / OLD MINER / SUKI, like the JJ warning.
   Once per buyer per day; it closes by itself after 8 seconds and never covers a JJ or RTS warning. */
let minerPopped = load('mymp_miner_popped', { day: '', keys: {} });
function minerPopup(comment) {
  const day = dailyTabName();
  if (minerPopped.day !== day) minerPopped = { day, keys: {} };
  const key = handleKey(comment.username);
  if (!key || minerPopped.keys[key]) return;
  const k = minerKind(comment);
  if (!k) return; // the miner list is not read yet
  minerPopped.keys[key] = 1;
  store('mymp_miner_popped', minerPopped);
  if (document.getElementById('jjPopup')) return; // a JJ or RTS warning is showing: that one matters more
  const name = comment.displayName || comment.username;
  const h = minerHistory(comment);
  const color = k.kind === 'NEW MINER' ? '#1f6feb' : k.kind === 'SUKI' ? '#1a7f37' : '#0e7c86';
  const lines = [`${name} (${comment.username})`, `Comment: "${comment.message}"`];
  if (k.kind === 'NEW MINER') lines.push('Unang beses mag-mine sa live natin');
  else lines.push(`Naka-mine na sa ${h.lives} live · ${h.items} items · ${money(Math.round(h.amount).toLocaleString())}${h.jj ? ` · JJ ${h.jj}` : ''}`);
  document.getElementById('minerPopup')?.remove();
  const close = () => box.remove();
  const box = el('div', {
    id: 'minerPopup',
    style: 'position:fixed;inset:0;z-index:99998;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45)',
    onclick: (e) => { if (e.target === box) close(); },
  },
    el('div', { style: `background:${color};color:#fff;border-radius:18px;padding:24px 34px;max-width:560px;width:90%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.5);font-family:inherit` },
      el('div', { style: 'font-size:50px;line-height:1' }, k.kind === 'NEW MINER' ? '🆕' : k.kind === 'SUKI' ? '⭐' : '↺'),
      el('div', { style: 'font-size:30px;font-weight:900;margin:10px 0 8px' }, `${k.kind}!`),
      ...lines.map((line) => el('div', { style: 'font-size:18px;font-weight:600;margin:4px 0;word-break:break-word' }, line)),
      el('button', { style: 'margin-top:16px;background:#fff;color:#111;border:0;border-radius:10px;padding:10px 28px;font-size:18px;font-weight:800;cursor:pointer', onclick: close }, 'OK'),
    ));
  document.body.append(box);
  setTimeout(close, 8000);
}
function renderMinerTag() {
  const tag = $('minerTag');
  if (!tag) return;
  const k = buyer ? minerKind(buyer) : null;
  tag.hidden = !k;
  if (!k) return;
  tag.className = `tag ${k.cls}`;
  tag.textContent = k.text;
  tag.title = k.title;
}

function renderBuyer() {
  renderMinerTag();
  const has = Boolean(buyer);
  $('buyerStatus').textContent = has ? (buyer.status === 'edited' ? 'EDITED' : 'DETECTED') : 'WAITING';
  $('buyerName').textContent = has ? (buyer.displayName || Label.nameFromHandle(buyer.username)) : 'No buyer yet';
  $('buyerHandle').textContent = has ? buyer.username : '@—';
  $('buyerComment').textContent = has ? buyer.comment : 'Pin a comment to begin';
  if (document.activeElement !== $('buyerPrice')) $('buyerPrice').value = has ? buyer.price : '';
  $('qtyValue').textContent = has ? buyer.quantity : S.labelQuantity;
  renderPrintBtn();
  for (const id of ['printBtn', 'previewBtn', 'editBuyerBtn', 'pngBtn', 'copyBtn', 'buyerPrice', 'qtyDown', 'qtyUp']) $(id).disabled = !has;
  const presets = S.pricePresets.map((price) => el('button', {
    class: `pricePill${has && Number(buyer.price) === price ? ' active' : ''}`,
    text: money(price),
    disabled: undefined,
    onclick: () => {
      if (!buyer) return;
      buyer.price = price;
      renderBuyer();
    },
  }));
  // FREE: for ayuda and giveaway items. The sticker says FREE and the sheet row gets MOP = FREE.
  const free = el('button', {
    class: `pricePill${has && !(Number(buyer.price) > 0) ? ' active' : ''}`,
    text: 'FREE',
    title: 'Free item (ayuda, giveaway): ₱0, the sticker says FREE',
    onclick: () => {
      if (!buyer) return;
      Object.assign(buyer, { price: 0, pf: false, pfDiscount: 0, codPrice: undefined });
      renderBuyer();
    },
  });
  $('quickPrices').replaceChildren(...presets, free, el('button', { class: 'pricePill', onclick: openManual }, icon('plus'), 'Manual'));
  drawIcons();
}

function renderFeed() {
  const mine = comments.filter((c) => Label.isMineComment(c.message));
  const shown = feedFilter === 'mine' ? mine : comments;
  $('allCount').textContent = comments.length;
  $('mineCount').textContent = mine.length;
  $('feedCount').textContent = comments.length;
  for (const button of $$('[data-filter]')) button.classList.toggle('active', button.dataset.filter === feedFilter);
  $('feedEmpty').hidden = shown.length > 0;
  $('feed').replaceChildren(...shown.map((c) => {
    const isMine = Label.isMineComment(c.message);
    const basePrice = codePriceMode() ? codePrice(c.message)
      : S.fixedPrices ? (isMine ? commentPrice(c.message, 0) || null : null) : Label.priceTag(c.message);
    const pfOff = basePrice && isPfComment(c.message) ? pfDiscount(Number(basePrice)) : 0;
    const price = basePrice && isPfComment(c.message) ? `PF ${Number(basePrice) - (pfOff < Number(basePrice) ? pfOff : 0)}` : basePrice;
    const name = c.displayName || c.username;
    const initials = name.replace(/^@/, '').slice(0, 2).toUpperCase();
    return el('li', { class: `comment${c.isPinned ? ' pinned' : isMine ? ' mine' : ''}` },
      el('span', { class: 'avatar', text: initials }),
      el('div', { class: 'cBody' },
        el('div', { class: 'cTop' },
          el('b', { text: name }),
          c.platform === 'tiktok' ? el('span', { class: 'tag cyan mono tiny', text: c.username }) : null,
          el('span', { class: 'mono dim tiny', text: c.timestamp }),
          isMine ? el('span', { class: 'tag amber tiny', text: '🔥 MINE' }) : null,
          price ? el('span', { class: 'tag green tiny', text: String(price).startsWith('PF ') ? `PF ${money(String(price).slice(3))}` : money(price) }) : null),
        el('div', { class: 'cText', text: `“${c.message}”` })),
      el('button', { class: `pinBtn${c.isPinned ? ' on' : ''}`, onclick: () => pinComment(c) }, icon('pin'), c.isPinned ? 'PINNED' : 'PIN'));
  }));
  drawIcons();
}

function renderLedger() {
  $('ledgerCount').textContent = ledger.length;
  const labels = ledger.reduce((sum, r) => sum + (r.quantity || 1), 0);
  const total = ledger.reduce((sum, r) => sum + Number(r.price || 0) * (r.quantity || 1), 0);
  $('ledgerTotal').textContent = money(total.toLocaleString());
  $('ledgerLabels').textContent = `(${plural(labels, 'label')})`;
  $('ledgerEmpty').hidden = ledger.length > 0;
  if (typeof scheduleBuyersReload === 'function') scheduleBuyersReload(); // the live pin dashboard reads the sheet again a moment after each print
  $('ledger').replaceChildren(...ledger.slice(0, 200).map((record) => el('li', { class: 'ledgerRow' },
    icon('circle-check'),
    el('div', { class: 'grow1' },
      el('div', {}, el('b', { class: 'cyanText mono', text: record.username }), ' ', el('b', { class: 'amberText', text: money(record.price) }), record.quantity > 1 ? el('span', { class: 'dim tiny', text: ` × ${record.quantity}` }) : null, record.reprint ? el('span', { class: 'dim tiny', text: ' · reprint' }) : null),
      el('div', { class: 'dim tiny' }, `“${record.comment}” • `, el('span', { class: 'mono', text: record.printedAt }))),
    el('button', { class: 'chipBtn', title: 'Invoice for this buyer', onclick: () => openInvoice(record.username) }, icon('receipt'), 'Invoice'),
    el('button', {
      class: 'chipBtn',
      onclick: () => enqueue({
        buyer: { username: record.username, displayName: record.displayName, comment: record.comment, price: record.price, platform: record.platform, pf: record.pf, codPrice: record.codPrice, pfDiscount: record.pfDiscount, proofUrl: record.proofUrl, timestamp: Date.now() },
        quantity: record.quantity || 1,
        reprint: true,
      }),
    }, icon('rotate-ccw'), 'Reprint'))));
  drawIcons();
}

const live = { tiktok: { state: 'disconnected' }, facebook: { state: 'disconnected' } };

function refresh() {
  const isFb = S.platform === 'facebook';
  const paper = activePaper();
  const size = paper === '40x20' ? '40×20 mm' : '50×30 mm';
  const hi = printer.dpi() === 300;
  const px = paper === '40x20' ? (hi ? '472×236' : '320×160') : (hi ? '584×354' : '384×240');
  const qty = S.labelQuantity;
  const status = live[S.platform];

  // Choice buttons, toggles and inputs shared across the page.
  for (const b of $$('[data-set]')) b.classList.toggle('active', S[b.dataset.set] === b.dataset.value);
  renderRoll();
  renderProofBtn();
  for (const b of $$('[data-set-num]')) b.classList.toggle('active', Number(S[b.dataset.setNum]) === Number(b.dataset.value));
  for (const node of $$('[data-onoff]')) node.textContent = S[node.dataset.onoff] ? 'ON' : 'OFF';
  for (const b of $$('[data-toggle]')) b.classList.toggle('activeOn', Boolean(S[b.dataset.toggle]));
  for (const input of $$('[data-setting]')) {
    if (document.activeElement === input) continue;
    if (input.type === 'checkbox') input.checked = Boolean(S[input.dataset.setting]);
    else input.value = S[input.dataset.setting] ?? '';
  }
  if (document.activeElement !== $('presetsInput')) $('presetsInput').value = S.pricePresets.join(', ');
  renderPriceResult();
  renderPfResult();

  // Header.
  const fbFound = live.facebook?.state !== 'disconnected' && live.facebook?.username;
  const fbHandle = S.fbVideoId ? `Video ${S.fbVideoId}`
    : fbFound ? `Live ${live.facebook.username}` : `${S.fbPageName || 'FB Page'}: finds live`;
  $('handleText').textContent = isFb ? fbHandle : S.hostHandle;
  $('fbPageTag').textContent = S.fbPageName ? `Page: ${S.fbPageName}` : S.fbAccessToken ? 'Token added' : 'Not connected';
  $('fbPageTag').className = `tag ${S.fbAccessToken ? 'green' : ''}`;
  $('autoState').textContent = S.autoPrint ? 'ON' : 'OFF';
  $('autoBtn').classList.toggle('on', S.autoPrint);
  const labels = { connected: 'Live Connected', connecting: 'Connecting…', waiting: 'Auto: waiting for LIVE', disconnected: 'Live Disconnected' };
  $('liveText').textContent = labels[status.state] ?? labels.disconnected;
  $('liveBtn').className = `hbtn live ${status.state === 'waiting' ? 'connecting' : status.state}`;
  $('soundBtn').classList.toggle('off', !S.soundAlerts);

  const connected = printer.connected;
  const pairText = S.printerConnectionMode === 'demo' ? 'Demo Printer'
    : S.printerConnectionMode === 'share' ? (window.PHONE_APP ? 'Printer: app' : 'Printer app (Share)')
    : S.printerConnectionMode === 'system' ? (window.PHONE_APP ? 'Phone print' : 'System Print')
      : S.printerConnectionMode === 'flashble'
        ? (flash.connecting ? 'Connecting…' : flash.connected ? flash.name() : 'Pair FlashLabel')
        : printer.connecting ? 'Connecting…' : connected ? printer.name() : 'Pair Niimbot';
  $('pairText').textContent = pairText;
  $('pairBtn').classList.toggle('on', S.printerConnectionMode === 'ble' ? connected
    : S.printerConnectionMode === 'flashble' ? flash.connected : true);
  $('connectText2').textContent = connected ? 'Disconnect Niimbot' : 'Connect Niimbot Bluetooth';

  // Labels and summaries.
  $('platformWord').textContent = isFb ? 'FACEBOOK LIVE' : 'TIKTOK LIVE';
  $('handleMicro').textContent = isFb ? 'FACEBOOK NAME' : 'TIKTOK @USERNAME';
  $('feedTitle').textContent = isFb ? 'FACEBOOK LIVE COMMENTS' : 'TIKTOK LIVE COMMENTS';
  $('feedHandle').textContent = isFb ? (S.fbVideoId || (fbFound ? live.facebook.username : 'live found on connect')) : S.hostHandle;
  $('feedDot').className = `statusDot ${status.state === 'waiting' ? 'connecting' : status.state}`;
  $('liveError').hidden = !status.error;
  $('liveErrorText').textContent = status.error ?? '';
  for (const node of $$('.cur')) node.textContent = S.currencySymbol;
  for (const node of $$('.qtyText')) node.textContent = plural(qty, 'label');
  for (const node of $$('.qtyPlain')) node.textContent = plural(qty, 'copy').replace('copys', 'copies');
  for (const node of $$('.activeSize')) node.textContent = size.replace(' mm', ' mm');
  for (const node of $$('.activeSizeRoll')) node.textContent = `${size.replace(' mm', 'mm')} Roll`;
  for (const node of $$('.sizePlain')) node.textContent = paper;
  for (const node of $$('.qrName')) node.textContent = { fb_page: 'FB PAGE', tiktok_profile: 'TIKTOK', custom: 'LINK' }[S.qrType];
  $('qrWord').textContent = { fb_page: 'FB PAGE', tiktok_profile: 'TIKTOK', custom: 'LINK' }[S.qrType];
  $('qrUrlText').textContent = Label.qrTarget(S).url;
  const dims = `${px} px (${hi ? 300 : 203} DPI)`;
  $('canvasText').textContent = dims;
  $('canvasText2').textContent = `Canvas: ${px} px`;
  $('rollText').textContent = paper === '40x20' ? 'Compact 40×20mm Roll' : 'Standard 50×30mm Roll';
  renderAutoPaper();
  $('dpiTag').textContent = `${hi ? 300 : 203} DPI`;
  $('dpiText').textContent = `${hi ? 300 : 203} DPI Head`;
  $('protocolText').textContent = `Protocol: ${connected ? (printer.client.getPrintTaskType() ?? 'B1') : 'Auto'}`;
  $('densityText').textContent = S.niimbotDensity;
  $('copyTag').textContent = plural(qty, 'Copy').replace('Copys', 'Copies');
  $('stepValue').textContent = qty;
  $('workflowText').textContent = `Workflow: ${S.autoPrint ? 'Auto-Print' : 'Manual Print'}`;
  $('autoTag').textContent = S.autoPrint ? 'ENABLED' : 'DISABLED';
  $('autoTag').className = `tag ${S.autoPrint ? 'green' : ''}`;
  $('offX').textContent = `${S.niimbotOffsetX}px`;
  $('offY').textContent = `${S.niimbotOffsetY >= 0 ? '+' : ''}${S.niimbotOffsetY}px`;
  const modelLabel = $$('[data-setting="niimbotModelKey"]')[0].selectedOptions[0]?.textContent ?? 'Auto-Detect (Any Niimbot)';
  $('setupText').textContent = `${modelLabel} · ${size} · ${plural(qty, 'copy').replace('copys', 'copies')}`;
  $('removeLogo').hidden = !S.customLogoUrl;

  $('printBar').hidden = !failedJob;
  $('printBtn').classList.toggle('busy', printing);
  renderBuyerQty();
  renderPrintBtn();
  if (!$('previewModal').hidden) renderPreview();
  drawIcons();
}

function renderBuyerQty() {
  $('qtyValue').textContent = buyer ? buyer.quantity : S.labelQuantity;
}

/* ---------- generic setting controls ---------- */

const PRICE_BOX_KEYS = ['priceBase', 'lockPrice', 'grabPrice', 'autoPrice'];

/** The prices the boxes give, such as { mine: 180, lock: 210, grab: 230 }, or null with no base. */
function boxPrices() {
  const base = Number(S.priceBase);
  if (!(base > 0)) return null;
  const price = (v) => (Number(v) > 0 ? Number(v) : null);
  return { mine: base, lock: price(S.lockPrice), grab: price(S.grabPrice), autolock: price(S.autoPrice) };
}

/** Turns the price boxes into the word prices and quick presets the rest of the app already uses. */
function applyPriceBoxes() {
  const p = boxPrices();
  if (!p) return;
  const parts = [`mine=${p.mine}`];
  // Short spellings buyers type: "lak", "lok", "lck", "LK25" are a lock; "grb", "grabbed" are a grab.
  if (p.lock) parts.push(`lock=${p.lock}`, `lak=${p.lock}`, `lok=${p.lock}`, `lck=${p.lock}`, `lk=${p.lock}`);
  if (p.grab) parts.push(`grab=${p.grab}`, `grabbed=${p.grab}`, `grb=${p.grab}`);
  // "auto" alone, "auto 25", "AL25" and "A25" are an auto lock too.
  if (p.autolock) parts.push(`autolock=${p.autolock}`, `auto=${p.autolock}`, `al=${p.autolock}`);
  S.wordPrices = parts.join(', ');
  S.fixedPrices = true;
  S.pricePresets = [...new Set([p.mine, p.lock, p.grab, p.autolock].filter((v) => v > 0))];
}

function renderPriceResult() {
  const node = $('priceResult');
  if (!node) return;
  const cur = S.currencySymbol || '₱';
  if (codePriceMode()) {
    const bits = ['MINE = the number in the comment'];
    if (String(S.addLock).trim() !== '') bits.push(`LOCK = number + ${cur}${Number(S.addLock) || 0}`);
    if (String(S.addGrab).trim() !== '') bits.push(`GRAB = number + ${cur}${Number(S.addGrab) || 0}`);
    if (String(S.addAuto).trim() !== '') bits.push(`AUTO LOCK = number + ${cur}${Number(S.addAuto) || 0}`);
    node.textContent = `Price from comment: ${bits.join(' · ')} (e.g. "180 lock" = ${cur}${180 + (Number(S.addLock) || 0)})`;
    return;
  }
  const p = boxPrices();
  if (!p) return;
  const bits = [`MINE ${cur}${p.mine}`];
  if (p.lock) bits.push(`LOCK ${cur}${p.lock}`);
  if (p.grab) bits.push(`GRAB ${cur}${p.grab}`);
  if (p.autolock) bits.push(`AUTO LOCK ${cur}${p.autolock}`);
  node.textContent = `Prices now: ${bits.join(' · ')}`;
}

/** The roll switch in Printer settings: says where each kind of label goes. */
function renderRoll() {
  const shipping = S.rollLoaded === 'shipping';
  const how = {
    system: 'by USB to your default Windows printer (set to 50×30)',
    ble: 'to the Niimbot by Bluetooth',
    flashble: 'to the FlashLabel by Bluetooth (test)',
    share: "to your printer's own app, through the Share menu",
    demo: 'nowhere: Demo is on, nothing prints',
  }[S.printerConnectionMode] || 'to your printer';
  const note = $('rollStickerNote');
  if (note) {
    note.textContent = shipping
      ? 'Live stickers wait while the shipping roll is in. Switch back to Live stickers before the live.'
      : `Live stickers print ${how}. Change the sticker printer below.`;
    note.classList.toggle('warn', shipping);
  }
  const box = $('rollShipping');
  if (box) box.hidden = !shipping;
  const shipNote = $('rollShippingNote');
  if (shipNote) {
    shipNote.textContent = S.shipPrinter
      ? `Shipping labels go to "${S.shipPrinter}" by USB after the print preview checks its paper is 100×150.`
      : 'Pick the Windows printer set to 100×150, or pick it in the print preview when you print.';
  }
}

function changeSetting(key, value) {
  S[key] = value;
  if (PRICE_BOX_KEYS.includes(key)) { applyPriceBoxes(); renderBuyer(); }
  if (key === 'labelQuantity' && buyer) buyer.quantity = value;
  if (key === 'paperSizeMode' && value !== 'auto') S.activePaperSize = value;
  if (key === 'fbAccessToken') S.fbPageName = ''; // A pasted token may be for another Page.
  if (key === 'hostHandle' || key === 'qrCustomUrl' || key === 'qrLabel') { /* Picked up on next draw. */ }
  saveSettings();
  refresh();
  if (key === 'paperSizeMode' || key === 'printerConnectionMode') refreshWinPaper(true);
  if (key === 'currencySymbol' || key === 'labelQuantity') renderBuyer();
  if (key === 'rollLoaded') pumpQueue();
  if (key === 'currencySymbol') { renderFeed(); renderLedger(); }
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.set) changeSetting(target.dataset.set, target.dataset.value);
  else if (target.dataset.setNum) changeSetting(target.dataset.setNum, Number(target.dataset.value));
  else if (target.dataset.toggle) changeSetting(target.dataset.toggle, !S[target.dataset.toggle]);
  else if (target.dataset.step) changeSetting('labelQuantity', clampQty(S.labelQuantity + Number(target.dataset.step)));
  else if (target.dataset.filter) { feedFilter = target.dataset.filter; renderFeed(); } else if (target.dataset.nudge) {
    const [axis, delta] = target.dataset.nudge.split(':');
    const key = axis === 'x' ? 'niimbotOffsetX' : 'niimbotOffsetY';
    changeSetting(key, Math.max(-40, Math.min(40, Number(S[key]) + Number(delta))));
  } else if ('close' in target.dataset) closeModals();
});

for (const input of $$('[data-setting]')) {
  const handler = () => changeSetting(input.dataset.setting, input.type === 'checkbox' ? input.checked : input.value);
  input.addEventListener(input.tagName === 'SELECT' || input.type === 'checkbox' ? 'change' : 'input', handler);
}

$('presetsInput').addEventListener('input', () => {
  S.pricePresets = $('presetsInput').value.split(',').map((v) => Number(v.trim())).filter((v) => v > 0).slice(0, 12);
  saveSettings();
  renderBuyer();
});

for (const input of $$('.logoFile')) {
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      // Shrunk first: a phone photo would not fit in browser storage.
      const bitmap = await createImageBitmap(file);
      const fit = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
      const canvas = el('canvas', { width: Math.round(bitmap.width * fit), height: Math.round(bitmap.height * fit) });
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      S.customLogoUrl = canvas.toDataURL('image/png');
      S.logoType = 'custom_upload';
      saveSettings();
      refresh();
      toast('Logo updated');
    } catch {
      toast('Could not read that image', 'Try a PNG or JPG file.', 'error');
    }
  });
}
$('removeLogo').addEventListener('click', () => {
  S.customLogoUrl = '';
  S.logoType = 'brand_script';
  saveSettings();
  refresh();
});

/* ---------- preview window ---------- */

let countdown = null;
let previewVersion = 0;

function openPreview(withCountdown = false) {
  if (!buyer) return;
  pending = { ...buyer };
  $('pvName').value = pending.displayName || '';
  $('pvUser').value = pending.username;
  $('pvPrice').value = pending.price;
  $('pvQty').textContent = pending.quantity;
  $('previewModal').hidden = false;
  clearInterval(countdown);
  countdown = null;
  if (withCountdown) {
    let left = 3;
    pending.countdown = left;
    countdown = setInterval(() => {
      left -= 1;
      if (pending) pending.countdown = left;
      if (left <= 0) confirmPreview();
      else renderPreview();
    }, 1000);
  }
  renderPreview();
}

function collectPreview() {
  const username = $('pvUser').value.trim();
  pending.displayName = $('pvName').value.trim();
  pending.username = pending.platform === 'facebook' ? username : `@${username.replace(/^@+/, '')}`;
  pending.price = Number($('pvPrice').value) || 0;
}

async function renderPreview() {
  if (!pending) return;
  const version = ++previewVersion;
  collectPreview();
  const canvas = await Label.draw(pending, S, {
    paper: activePaper(), dpi: printer.dpi(), thermal: $('pvThermal').checked, date: new Date(), guides: S.showAlignmentGuides,
  });
  if (version !== previewVersion || !pending) return;
  const view = $('pvCanvas');
  view.width = canvas.width;
  view.height = canvas.height;
  view.getContext('2d').drawImage(canvas, 0, 0);
  $('pvOffset').textContent = `Offset: X=${S.niimbotOffsetX}px, Y=${S.niimbotOffsetY >= 0 ? '+' : ''}${S.niimbotOffsetY}px`;
  $('pvSummary').textContent = `${pending.quantity}x ${activePaper()} label for ${pending.username}`;
  const ready = S.printerConnectionMode === 'ble' ? printer.connected
    : S.printerConnectionMode === 'flashble' ? flash.connected : true;
  $('pvReady').textContent = ready ? '✓ Live Ready:' : 'Printer not paired:';
  $('pvReady').className = ready ? 'okText' : 'amberText';
  $('pvConfirmText').textContent = countdown
    ? `PRINTING IN ${pending.countdown}s (${priceText(pending.price)})`
    : `CONFIRM & PRINT (${priceText(pending.price)})`;
}

function confirmPreview() {
  if (!pending) return;
  clearInterval(countdown);
  countdown = null;
  collectPreview();
  buyer = { ...buyer, ...pending, status: buyer?.status };
  delete buyer.countdown;
  printBuyer(buyer, pending.quantity);
  closeModals();
  renderBuyer();
}

function closeModals() {
  clearInterval(countdown);
  countdown = null;
  pending = null;
  for (const modal of $$('.modal')) modal.hidden = true;
  refresh();
}

for (const id of ['pvName', 'pvUser', 'pvPrice']) $(id).addEventListener('input', () => { stopCountdown(); renderPreview(); });
$('pvThermal').addEventListener('change', renderPreview);
$('pvConfirm').addEventListener('click', confirmPreview);
$('pvQtyDown').addEventListener('click', () => { pending.quantity = clampQty(pending.quantity - 1); $('pvQty').textContent = pending.quantity; stopCountdown(); renderPreview(); });
$('pvQtyUp').addEventListener('click', () => { pending.quantity = clampQty(pending.quantity + 1); $('pvQty').textContent = pending.quantity; stopCountdown(); renderPreview(); });
$('pvReset').addEventListener('click', resetOffset);
$('resetOffset').addEventListener('click', resetOffset);
function resetOffset() {
  S.niimbotOffsetX = 0;
  S.niimbotOffsetY = 4;
  saveSettings();
  refresh();
}
function stopCountdown() {
  clearInterval(countdown);
  countdown = null;
}

async function exportCanvas() {
  return Label.draw(buyer, S, { paper: activePaper(), dpi: printer.dpi(), date: new Date() });
}
function downloadPng(canvas, name) {
  const link = el('a', { href: canvas.toDataURL('image/png'), download: `label-${handleKey(name) || 'buyer'}.png` });
  link.click();
}
async function copyPng(canvas) {
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Label copied', 'Paste it into any app.');
  } catch {
    toast('Could not copy the image', 'Use the PNG button instead.', 'error');
  }
}
$('pngBtn').addEventListener('click', async () => downloadPng(await exportCanvas(), buyer.username));
$('copyBtn').addEventListener('click', async () => copyPng(await exportCanvas()));
$('pvPng').addEventListener('click', () => downloadPng($('pvCanvas'), pending?.username));
$('pvCopy').addEventListener('click', () => copyPng($('pvCanvas')));

/* ---------- manual buyer window ---------- */

function openManual() {
  $('mPaste').value = '';
  $('mUser').value = '';
  $('mName').value = '';
  $('mComment').value = '';
  $('mPrice').value = buyer?.price ?? 280;
  const presets = S.pricePresets.map((price) => el('button', { type: 'button', class: 'pricePill', text: money(price), onclick: () => { $('mPrice').value = price; } }));
  const bump = (by) => el('button', { type: 'button', class: 'pricePill', text: `+${by}`, onclick: () => { $('mPrice').value = (Number($('mPrice').value) || 0) + by; } });
  $('mPresets').replaceChildren(...presets, bump(50), bump(100));
  $('manualModal').hidden = false;
  drawIcons();
  $('mPaste').focus();
}

function fillManual(text) {
  const parsed = Label.parseComment(text, S.platform, Number($('mPrice').value) || 280);
  $('mUser').value = parsed.username;
  $('mName').value = parsed.displayName === 'Buyer' ? '' : parsed.displayName;
  $('mComment').value = parsed.comment;
  $('mPrice').value = commentPrice(parsed.comment, parsed.price);
}
$('mPaste').addEventListener('input', () => { if ($('mPaste').value.trim()) fillManual($('mPaste').value); });
$('mPasteBtn').addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    $('mPaste').value = text;
    if (text.trim()) fillManual(text);
  } catch {
    toast('Paste it into the box', 'The browser did not allow reading the clipboard.', 'info');
  }
});

function manualBuyer() {
  const raw = $('mUser').value.trim();
  if (!raw) return null;
  const username = S.platform === 'facebook' ? raw.replace(/^@+/, '') : `@${raw.replace(/^@+/, '')}`;
  return {
    username,
    displayName: $('mName').value.trim() || Label.nameFromHandle(username),
    comment: $('mComment').value.trim() || 'mine',
    price: Number($('mPrice').value) || 0,
    platform: S.platform,
    status: 'edited',
  };
}
$('mSet').addEventListener('click', () => {
  const next = manualBuyer();
  if (!next) { $('mUser').focus(); return; }
  next.sheetKey = `manual:${Date.now()}`;
  setBuyer(next, false);
  closeModals();
});
$('manualForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const next = manualBuyer();
  if (!next) return;
  next.sheetKey = `manual:${Date.now()}`;
  setBuyer(next, false);
  printBuyer(buyer);
  closeModals();
});

/* ---------- buttons ---------- */

$('autoBtn').addEventListener('click', () => changeSetting('autoPrint', !S.autoPrint));
$('soundBtn').addEventListener('click', () => { audioContext(); changeSetting('soundAlerts', !S.soundAlerts); });
$('settingsBtn').addEventListener('click', () => { $('settingsModal').hidden = false; refreshWinPaper(true); });
refreshWinPaper(true);
$('previewBtn').addEventListener('click', () => openPreview());
$('alignBtn').addEventListener('click', () => {
  if (!buyer) { toast('Pin a buyer first', 'Click PIN on a comment, or Test PIN.', 'info'); return; }
  openPreview();
});
$('printBtn').addEventListener('click', () => printBuyer(buyer));
$('testPrintBtn').addEventListener('click', () => {
  enqueue({
    test: true,
    quantity: 1,
    buyer: { username: '@test_label', displayName: 'Test Label', comment: 'test print', price: 280, platform: 'tiktok', timestamp: Date.now() },
  });
});
$('pasteBtn').addEventListener('click', pasteFromClipboard);
$('pasteBtn2').addEventListener('click', pasteFromClipboard);
$('testLinkBtn').addEventListener('click', () => {
  const { url } = Label.qrTarget(S);
  if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener');
});
$('testPinBtn').addEventListener('click', () => {
  const sample = SAMPLE_PINS[Math.floor(Math.random() * SAMPLE_PINS.length)];
  setBuyer({ ...sample, platform: S.platform }, true);
});
function addSample() {
  const sample = SAMPLE_COMMENTS[Math.floor(Math.random() * SAMPLE_COMMENTS.length)];
  receiveComment({ ...sample, id: `sim_${crypto.randomUUID()}`, platform: S.platform });
}
$('simBtn').addEventListener('click', addSample);
$('sampleBtn').addEventListener('click', addSample);
$('debugBtn').addEventListener('click', () => { $('debugLog').hidden = !$('debugLog').hidden; });
$('clearFeedBtn').addEventListener('click', () => { comments = []; renderFeed(); });
$('qtyDown').addEventListener('click', () => { buyer.quantity = clampQty(buyer.quantity - 1); renderBuyerQty(); });
$('qtyUp').addEventListener('click', () => { buyer.quantity = clampQty(buyer.quantity + 1); renderBuyerQty(); });
/** COD or PF for one buyer: PF takes the PF discount off (PF badge even with no discount); COD restores the price (COD badge). */
function withPayment(b, kind) {
  if (kind === 'pf') {
    if (b.pf) return b;
    const base = Number(b.price) || 0;
    const off = pfDiscount(base);
    const use = off && off < base ? off : 0;
    return { ...b, pf: true, cod: false, codPrice: base, pfDiscount: use, price: base - use };
  }
  const base = b.pf ? (b.codPrice ?? (Number(b.price) + (Number(b.pfDiscount) || 0))) : b.price;
  return { ...b, pf: false, cod: true, codPrice: undefined, pfDiscount: 0, price: base };
}
/** Settings -> Sticker payment: Auto (PF only when the comment says PF, COD otherwise), All COD or All PF. */
function applyPayDefault(b) {
  const mode = S.payDefault || 'auto';
  if (mode === 'pf') return withPayment(b, 'pf');
  if (mode === 'cod') return withPayment(b, 'cod');
  return b.pf ? b : withPayment(b, 'cod');
}
$('buyerPrice').addEventListener('input', () => {
  if (!buyer) return;
  buyer.price = Number($('buyerPrice').value) || 0;
  renderBuyer();
});
$('editBuyerBtn').addEventListener('click', () => {
  $('editName').value = buyer.displayName || '';
  $('editUser').value = buyer.username;
  $('editComment').value = buyer.comment;
  $('buyerView').hidden = true;
  $('buyerEdit').hidden = false;
});
$('editCancel').addEventListener('click', () => { $('buyerView').hidden = false; $('buyerEdit').hidden = true; });
$('buyerEdit').addEventListener('submit', (event) => {
  event.preventDefault();
  let username = $('editUser').value.trim();
  username = buyer.platform === 'facebook' ? username.replace(/^@+/, '') : `@${username.replace(/^@+/, '')}`;
  Object.assign(buyer, { username, displayName: $('editName').value.trim(), comment: $('editComment').value.trim() || 'mine', status: 'edited' });
  $('buyerView').hidden = false;
  $('buyerEdit').hidden = true;
  renderBuyer();
});

$('addForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = $('addText').value.trim();
  if (!text) return;
  const typed = $('addUser').value.trim();
  const source = typed ? `${typed.startsWith('@') ? typed : `@${typed}`} ${text}` : text;
  const parsed = Label.parseComment(source, S.platform, buyer?.price ?? 280);
  const username = typed ? (typed.startsWith('@') ? typed : `@${typed}`) : parsed.username;
  const comment = {
    id: `add_${crypto.randomUUID()}`, username, displayName: parsed.displayName, platform: S.platform, message: typed ? text : parsed.comment, timestamp: timeNow(), isPinned: false,
  };
  comments = [comment, ...comments].slice(0, 100);
  $('addText').value = '';
  $('addUser').value = '';
  if (parsed.detected || /\b(?:mine|kuha|get|avail\w*)\b/i.test(text)) pinComment(comment);
  else renderFeed();
});

$('ledgerExport').addEventListener('click', () => {
  const safe = (value) => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // A comment must not run as a spreadsheet formula.
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [['Printed', 'Username', 'Name', 'Comment', 'Price', 'Qty', 'Platform'],
    ...ledger.map((r) => [r.printedAt, r.username, r.displayName, r.comment, r.price, r.quantity || 1, r.platform])];
  const csv = rows.map((row) => row.map(safe).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
  el('a', { href: url, download: `stickers-ledger-${new Date().toISOString().slice(0, 10)}.csv` }).click();
  URL.revokeObjectURL(url);
});
let clearArmed = 0;
$('ledgerClear').addEventListener('click', () => {
  // Two clicks instead of a browser dialog, so printing never freezes behind one.
  if (Date.now() - clearArmed > 4000) {
    clearArmed = Date.now();
    toast('Click the trash again to clear the ledger', 'This removes every printed record.', 'info');
    return;
  }
  ledger = [];
  saveLedger();
  renderLedger();
});

async function toggleFlash() {
  if (!navigator.bluetooth) {
    toast('This browser has no Bluetooth', 'Open this page in Chrome or Edge.', 'error');
    return;
  }
  try {
    if (flash.connected) await flash.disconnect();
    else {
      await flash.connect();
      toast(`Connected to ${flash.name()}`, 'FlashLabel Bluetooth is a test mode: print a test label first.');
      pumpQueue();
    }
  } catch (err) {
    if (err?.name !== 'NotFoundError') toast('Could not connect to the FlashLabel', err?.message || String(err), 'error', 8000);
  }
  refresh();
}

async function togglePrinter() {
  if (S.printerConnectionMode === 'flashble') { await toggleFlash(); return; }
  if (S.printerConnectionMode !== 'ble') {
    const title = { demo: 'Demo mode is on', share: 'Printing through your printer app' }[S.printerConnectionMode] || (window.PHONE_APP ? 'Phone print is on' : 'System Print is on');
    const sub = S.printerConnectionMode === 'share'
      ? "Connect the printer in its own app first. Each label opens the Share menu: pick the printer app and print."
      : 'Switch to Niimbot Bluetooth in Settings to pair a Niimbot.';
    toast(title, sub, 'info', 6000);
    return;
  }
  if (!navigator.bluetooth) {
    const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
    toast('This browser has no Bluetooth', apple
      ? 'iPhone and iPad do not allow it. In Settings → Printer pick "Printer app (Share)" and print through the NIIMBOT app.'
      : 'Open this page in Chrome. Or pick "Printer app (Share)" in Settings → Printer.', 'error', 10000);
    return;
  }
  try {
    if (printer.connected) {
      await printer.client.disconnect();
    } else {
      await printer.connect();
      const name = printer.client.getModelMetadata()?.model ?? 'Niimbot';
      toast(`Connected to ${name}`);
      pumpQueue();
    }
  } catch (err) {
    if (err?.name !== 'NotFoundError') toast('Could not connect to the printer', err?.message || String(err), 'error', 8000);
  }
  refresh();
}
// On a phone the printer button opens a chooser first, so FlashLabel and other brands are easy to find.
function openPrinterPick() {
  const bt = Boolean(navigator.bluetooth);
  for (const b of $$('#printerPickModal [data-pick]')) {
    b.hidden = b.hasAttribute('data-needs-bt') && !bt;
    b.classList.toggle('on', b.dataset.pick === S.printerConnectionMode);
  }
  $('pickNoBt').hidden = bt;
  $('printerPickModal').hidden = false;
}
for (const b of $$('#printerPickModal [data-pick]')) {
  b.addEventListener('click', () => {
    const mode = b.dataset.pick;
    $('printerPickModal').hidden = true;
    changeSetting('printerConnectionMode', mode);
    if (mode === 'ble' && !printer.connected) togglePrinter();
    else if (mode === 'flashble' && !flash.connected) toggleFlash();
    else if (mode === 'share') toast('Printer app is set', 'Connect the printer in its own app (e.g. FlashLabel). For each sticker tap Send to printer app.', 'success', 8000);
  });
}
$('pairBtn').addEventListener('click', () => {
  const directOn = (S.printerConnectionMode === 'ble' && printer.connected) || (S.printerConnectionMode === 'flashble' && flash.connected);
  if (window.PHONE_APP && !directOn) openPrinterPick();
  else togglePrinter();
});
$('connectBtn2').addEventListener('click', togglePrinter);

/* ---------- account in the header ---------- */

$('handleBtn').addEventListener('click', () => {
  $('handleBtn').hidden = true;
  $('handleForm').hidden = false;
  $('handleInput').value = S.platform === 'facebook' ? S.fbVideoId : S.hostHandle;
  $('handleInput').placeholder = S.platform === 'facebook' ? 'Empty = find the Page live by itself' : '@yourshop';
  $('handleInput').focus();
});
$('handleForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = $('handleInput').value.trim();
  if (S.platform === 'facebook') {
    changeSetting('fbVideoId', value);
  } else if (value) {
    changeSetting('hostHandle', value.startsWith('@') ? value : `@${value}`);
  }
  $('handleBtn').hidden = false;
  $('handleForm').hidden = true;
});

/* ---------- Connect Facebook (Settings) ---------- */

let fbPages = [];

function useFbPage(page) {
  S.fbAccessToken = page.token;
  S.fbPageName = page.name;
  saveSettings();
  refresh();
  $('fbSetupMsg').textContent = `Connected to ${page.name}. Go live as this Page, then click the live button on the FB LIVE tab.`;
}

$('fbSetupForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('fbSetupBtn').disabled = true;
  $('fbSetupText').textContent = 'Connecting…';
  $('fbSetupMsg').textContent = '';
  try {
    const response = await fetch('/api/facebook/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: $('fbAppId').value, appSecret: $('fbAppSecret').value, userToken: $('fbUserToken').value }),
    });
    const result = await response.json();
    if (!result.ok) {
      $('fbSetupMsg').textContent = result.error;
      return;
    }
    fbPages = result.pages;
    $('fbAppSecret').value = '';
    $('fbUserToken').value = '';
    $('fbPageSelect').replaceChildren(...fbPages.map((p, i) => el('option', { value: String(i) }, p.name)));
    $('fbPageChoice').hidden = fbPages.length < 2;
    useFbPage(fbPages[0]);
    if (fbPages.length > 1) $('fbSetupMsg').textContent += ' You manage several Pages: pick the right one above.';
  } catch {
    $('fbSetupMsg').textContent = 'Lost contact with the laptop app. Make sure its window is still open.';
  } finally {
    $('fbSetupBtn').disabled = false;
    $('fbSetupText').textContent = 'Connect Facebook';
  }
});
$('fbPageSelect').addEventListener('change', () => useFbPage(fbPages[Number($('fbPageSelect').value)]));

/* ---------- connection to the laptop app ---------- */

let socket = null;

function sendToServer(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function connectSocket() {
  socket = new WebSocket(`ws://${location.host}/ws`);
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    switch (message.type) {
      case 'status':
        live[message.platform] = message;
        log(`${message.platform} ${message.state}${message.error ? `: ${message.error}` : ''}`);
        refresh();
        if (message.platform === 'tiktok') autoConnect(message);
        break;
      case 'chat': receiveComment(message); break;
      case 'join': if (message.platform === 'tiktok') watchArrival(message, 'join'); break;
      case 'pin': receivePin(message); break;
      default:
    }
  };
  socket.onclose = ({ code }) => {
    if (code === 4001) {
      toast('Open in another tab', 'Close this tab so labels do not print twice.', 'error', 60000);
      return;
    }
    live.tiktok = { state: 'disconnected', error: 'Lost contact with the laptop app. Make sure its window is still open.' };
    live.facebook = { state: 'disconnected', error: live.tiktok.error };
    refresh();
    setTimeout(connectSocket, 2000);
  };
}

/**
 * Connects when the page opens; if the seller is not live yet, the laptop app waits and connects when the live starts.
 * It holds back after the seller disconnected on purpose, and after a failure such as the daily limit,
 * where retrying would only waste connections.
 */
let autoConnectChecked = false;
function autoConnect(status) {
  if (autoConnectChecked) return;
  autoConnectChecked = true;
  if (S.platform !== 'tiktok' || !S.liveAutoConnect) return;
  if (status.state === 'disconnected' && !status.error) {
    sendToServer({ type: 'connect', username: S.hostHandle, apiKey: S.eulerApiKey });
  }
}

function toggleLive() {
  const status = live[S.platform];
  const active = ['connected', 'connecting', 'waiting'].includes(status.state);
  if (status.state === 'waiting') toast('Auto connect is off', 'Click the live button again to turn it back on.', 'success', 6000);
  if (S.platform === 'facebook') {
    sendToServer(active ? { type: 'fbDisconnect' } : { type: 'fbConnect', videoId: S.fbVideoId, token: S.fbAccessToken });
  } else {
    S.liveAutoConnect = !active;
    saveSettings();
    sendToServer(active ? { type: 'disconnect' } : { type: 'connect', username: S.hostHandle, apiKey: S.eulerApiKey });
  }
}
$('liveBtn').addEventListener('click', toggleLive);
$('liveRetry').addEventListener('click', () => {
  // While waiting for the live, Try Again connects now instead of switching auto connect off.
  if (S.platform === 'tiktok' && live.tiktok.state === 'waiting') sendToServer({ type: 'connect', username: S.hostHandle, apiKey: S.eulerApiKey });
  else toggleLive();
});

/* ---------- keyboard ---------- */

window.addEventListener('keydown', (event) => {
  const previewOpen = !$('previewModal').hidden;
  if (event.key === 'Escape' && !$$('.modal').every((m) => m.hidden)) closeModals();
  else if (event.key === 'Enter' && previewOpen && !event.shiftKey && event.target.tagName !== 'BUTTON') {
    event.preventDefault();
    confirmPreview();
  }
});
window.addEventListener('paste', (event) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (!$$('.modal').every((m) => m.hidden)) return;
  const text = event.clipboardData?.getData('text');
  if (text?.trim()) pinPasted(text);
});

/* ---------- start ---------- */

renderBuyer();
renderFeed();
renderJj();
renderLedger();
refresh();
connectSocket();
syncSheet();
setInterval(syncSheet, SHEET_SYNC_MS);
refreshDayCounts();
setInterval(refreshDayCounts, DAY_COUNTS_MS);
renderSheetWrite();
sendSheetRows();
setInterval(sendSheetRows, SHEET_RETRY_MS);
printer.reconnectRemembered().then(pumpQueue);

/* ---------- move settings to another browser or laptop ---------- */

const STORE_PREFIX = 'mymp_';

$('exportSettings')?.addEventListener('click', () => {
  const data = {};
  for (const key of Object.keys(localStorage)) if (key.startsWith(STORE_PREFIX)) data[key] = localStorage.getItem(key);
  // The phone app is a public website, so it has no built-in sheet links: they travel in this file instead.
  try {
    const saved = JSON.parse(data.mymp_app_settings || '{}');
    const builtIn = Object.fromEntries(Object.entries(BUILTIN_MONTH_SHEETS).filter(([, link]) => /\/d\/[\w-]{25,}/.test(link) && !link.includes('sales-history')));
    saved.monthSheets = { ...builtIn, ...(saved.monthSheets || {}) };
    data.mymp_app_settings = JSON.stringify(saved);
  } catch { /* exported as it is */ }
  const blob = new Blob([JSON.stringify({ app: 'live-printer', exportedAt: new Date().toISOString(), data }, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `live-printer-settings-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Settings exported', 'Saved to your Downloads folder. It contains your sheet links and API key, so keep it private.', 'success', 8000);
});

$('importSettings')?.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const entries = Object.entries(parsed?.data || {}).filter(([key, value]) => key.startsWith(STORE_PREFIX) && typeof value === 'string');
    if (!entries.length) throw new Error('No settings in that file.');
    for (const [key, value] of entries) localStorage.setItem(key, value);
    toast('Settings imported', 'Reloading the app…', 'success', 3000);
    setTimeout(() => location.reload(), 800);
  } catch (err) {
    toast('Could not import settings', err?.message || 'Pick the file made by Export settings.', 'error', 8000);
  }
});

/* ---------- Invoice: copy-and-send list of what one buyer mined ---------- */
// Built from the Printed Stickers Ledger. Reprints are skipped so an item is never billed twice.
// With "Include unpaid from earlier lives", rows in the sheet's earlier daily tabs whose PAID and
// ORDER ID are still empty are added as their own section.
const ledgerTime = (r) => r.at || Date.parse(r.printedAt) || 0;
function invoiceRecords(period) {
  const now = Date.now();
  const start = liveDayStart();
  return ledger.filter((r) => {
    if (r.reprint) return false;
    const t = ledgerTime(r);
    if (period === 'all') return true;
    if (period === 'today') return t >= start.getTime();
    return t >= now - 24 * 60 * 60 * 1000; // last 24 hours: tonight's live plus the morning checkout window
  });
}
/** The daily tab name for a moment, without the manual tab override. */
function liveTabFor(date) {
  const d = liveDayStart(date);
  return `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const UNPAID_RANGE = 'this month and last month';
var UNPAID = { rows: [], dp: [], loadedFor: '', loading: false, error: '', tabsRead: [] };
// Downpayment typed in the invoice, per buyer (until the app is closed).
var INV_DP = {};
var INV_CUR = null;
async function loadUnpaid(force) {
  const id = sheetId();
  if (!id) { UNPAID.error = 'Add the Google Sheet link in Settings → Live Connection first.'; return; }
  // This month and last month. Each tab is read from its own month's sales file (a file can hold
  // old copies of another month's tabs); a month with no file of its own uses the sheet in Settings.
  const today = liveDayStart();
  const from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const byId = new Map();
  for (let d = new Date(today.getTime() + 3600000); liveDayStart(d) >= from; d = new Date(d.getTime() - 86400000)) {
    const day = liveDayStart(d);
    const tab = liveTabFor(d);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`;
    const link = typeof monthSheetLink === 'function' ? monthSheetLink(key) : '';
    const mid = link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || id;
    if (!byId.has(mid)) byId.set(mid, []);
    if (!byId.get(mid).includes(tab)) byId.get(mid).push(tab);
  }
  const loadedFor = [...byId].map(([k, list]) => `${k}|${list.join(',')}`).join(';');
  if (!force && UNPAID.loadedFor === loadedFor && !UNPAID.error) return;
  UNPAID.loading = true;
  renderUnpaidStatus();
  try {
    const rows = [], dp = [], tabsRead = [];
    let lastError = '';
    for (const [sid, list] of byId) {
      for (let i = 0; i < list.length; i += 31) {
        const part = list.slice(i, i + 31);
        try {
          const response = await fetch(`/api/sheet/unpaid?id=${encodeURIComponent(sid)}&tabs=${encodeURIComponent(part.join(','))}`);
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
          rows.push(...(data.rows || []));
          dp.push(...(data.dp || []));
          tabsRead.push(...(data.tabsRead || []));
        } catch (err) { lastError = err?.message || String(err); }
      }
    }
    if (!tabsRead.length) throw new Error(lastError || 'Could not read the daily tabs.');
    UNPAID.rows = rows;
    UNPAID.dp = dp;
    UNPAID.tabsRead = tabsRead;
    UNPAID.loadedFor = loadedFor;
    UNPAID.error = '';
  } catch (err) {
    UNPAID.error = oldServerHint(err);
  }
  UNPAID.loading = false;
}
function renderUnpaidStatus() {
  const node = $('invUnpaidStatus');
  if (!node) return;
  if (!$('invUnpaid').checked) { node.textContent = ''; return; }
  node.textContent = UNPAID.loading ? 'Reading the sheet…'
    : UNPAID.error ? `Unpaid items not added: ${UNPAID.error}`
      : `Checked ${plural(UNPAID.tabsRead.length, 'daily tab')} (${UNPAID_RANGE}). Unpaid = PAID and ORDER ID both empty.`;
}
/* Invoice from the Google Sheet: the rows of one daily tab, so a wrong or double print the seller
   already fixed in the sheet is not billed. */
var INV_SHEET = { tab: '', rows: [], loading: false, error: '', at: 0 };
const invFromSheet = () => ($('invSource')?.value || 'sheet') === 'sheet';
/* Monthly invoice: everything a buyer still has to pay in all the daily tabs of one month. */
const invFromMonth = () => $('invSource')?.value === 'month';
var INV_MONTH = { pick: '', key: '', rows: [], loading: false, error: '', at: 0, tabsRead: [], failed: [], turn: 0 };
function invMonthStart() {
  const live = liveDayStart();
  const m = String(INV_MONTH.pick || '').match(/^(\d{4})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : new Date(live.getFullYear(), live.getMonth(), 1);
}
const invMonthName = () => invMonthStart().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
async function loadInvoiceMonth() {
  const turn = ++INV_MONTH.turn;
  const start = invMonthStart();
  const key = monthKey(start);
  const link = monthSheetLink(key);
  const id = link ? link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] : sheetId();
  const done = (state) => Object.assign(INV_MONTH, { key, rows: [], loading: false, error: '', at: 0, tabsRead: [], failed: [] }, state);
  if (!id) { done({ error: link ? 'The sheet link for this month is not a Google Sheets link.' : 'Add the Google Sheet link in Settings first.' }); return; }
  done({ loading: true });
  renderInvoice();
  try {
    const tabs = await existingMonthTabs(id, start);
    const response = await fetch(`/api/sheet/month?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(tabs.join(','))}&month=${key}`);
    const data = await response.json();
    if (turn !== INV_MONTH.turn) return;
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    if (!data.found) throw new Error(data.error || 'Could not read the sheet.');
    const rows = rowsOfMonth(oneCopyPerDay(data.rows || []).rows, start);
    done({ rows, tabsRead: data.tabsRead || [], failed: data.failed || [], at: Date.now(),
      error: rows.length ? '' : `No ${invMonthName()} rows found in this sheet. If they are in another file, paste its link in “Sheet link for this month”.` });
  } catch (err) {
    if (turn === INV_MONTH.turn) done({ error: oldServerHint(err) });
  }
}
function reloadInvoiceMonth() { return loadInvoiceMonth().then(() => renderInvoice()); }
function renderInvoiceMonthPick() {
  const live = liveDayStart();
  $('invMonth').replaceChildren(...Array.from({ length: 12 }, (_, i) => {
    const d = new Date(live.getFullYear(), live.getMonth() - i, 1);
    return el('option', { value: monthKey(d), text: `${d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}${i ? '' : ' (this month)'}` });
  }));
  $('invMonth').value = monthKey(invMonthStart());
  $('invMonthSheet').value = monthSheetLink($('invMonth').value);
}
/** Month rows still to pay, per buyer: the same rules as the daily tab invoice. */
function monthInvoiceBuyers(add, map) {
  const hasDp = INV_MONTH.rows.some((r) => Number(r.dp) > 0);
  const dayNo = (r) => expenseDate(r.date)?.getTime() || 0;
  for (const r of [...INV_MONTH.rows].sort((a, b) => dayNo(a) - dayNo(b))) {
    const key = handleKey(r.username || r.name);
    if (!key) continue;
    const billable = (dashStatus(r) === 'unpaid' || personalToPay(r)) && !r.paid.trim() && r.amount > 0;
    if (billable && r.dp > 0) add(key, r.username || r.name, r.name).sheetDp += r.dp;
    else if (!hasDp && /\bDP\b|DOWN\s*PAY/i.test(r.order) && r.amount > 0) { add(key, r.username || r.name, r.name).sheetDp += r.amount; continue; }
    if (!billable) continue;
    (add(key, r.username || r.name, r.name).sheetItems ||= []).push({ ...sheetInvoiceEntry(r), date: r.date, tab: r.tab });
  }
  for (const [key, b] of map) {
    if (!b.sheetItems) { map.delete(key); continue; }
    // Proof photos from this app's stickers for the billed live days.
    const tabs = new Set(b.sheetItems.map((e) => e.tab).filter(Boolean));
    b.items = ledger.filter((r) => !r.reprint && handleKey(r.username) === key && tabs.has(liveTabFor(new Date(ledgerTime(r)))) && new Date(ledgerTime(r)).getFullYear() >= invMonthStart().getFullYear());
  }
  return [...map.values()];
}
async function loadInvoiceSheet(force) {
  const id = sheetId();
  const tab = $('invTab').value;
  if (!id) { INV_SHEET = { tab, rows: [], loading: false, error: 'Add the Google Sheet link in Settings first.', at: 0 }; return; }
  if (!tab) return;
  if (!force && INV_SHEET.tab === tab && !INV_SHEET.error && INV_SHEET.at) return;
  INV_SHEET.loading = true;
  renderInvoiceSheetStatus();
  try {
    const response = await fetch(`/api/sheet/day?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    INV_SHEET = { tab, rows: data.found ? data.rows : [], hasDp: Boolean(data.hasDp), loading: false, error: data.found ? '' : `There is no tab ${tab} in the sheet yet.`, at: Date.now() };
  } catch (err) {
    INV_SHEET = { tab, rows: [], loading: false, error: oldServerHint(err), at: 0 };
  }
}
function renderInvoiceSheetStatus() {
  const node = $('invSheetStatus');
  if (!node) return;
  if (invFromMonth()) {
    const m = INV_MONTH;
    node.textContent = m.loading ? `Reading ${invMonthName()}…`
      : m.error ? m.error
        : m.at ? `${invMonthName()} · ${m.tabsRead.length ? plural(m.tabsRead.length, 'daily tab') : 'Summary tab'} · ${plural(m.rows.length, 'row')} · read ${new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Only rows still to pay are billed.${m.failed.length ? ` WARNING: could not read ${m.failed.join(', ')}, so some items may be missing. Refresh before sending.` : ''}`
          : '';
    return;
  }
  if (!invFromSheet()) { node.textContent = ''; return; }
  node.textContent = INV_SHEET.loading ? 'Reading the daily tab…'
    : INV_SHEET.error ? INV_SHEET.error
      : INV_SHEET.at ? `Tab ${INV_SHEET.tab} · ${plural(INV_SHEET.rows.length, 'row')} · read ${new Date(INV_SHEET.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Only rows still to pay are billed (PAID empty, no order number). PAID, checked-out, CANCELLED, RTS, JJ and FREE rows are left out; unpaid PERSONAL rows are billed; DP comes off the total.${S.payDefault === 'pf' ? ' Settings is All PF: every row is billed as PF.' : ''}`
        : '';
}
/** One sheet row as an invoice line. A PF row has the regular price in AMOUNT. DEDUCTION also holds
    TikTok fees, so the PF discount comes from Settings -> PF discount (DEDUCTION only when Settings has none). */
/** A PERSONAL item with PAID empty is still to be collected: ORDER ID empty, PF or PERSONAL. */
function personalToPay(r) {
  return dashStatus(r) === 'personal' && !String(r.paid || '').trim() && /^(PF|PERSONAL)?$/i.test(String(r.order || '').trim());
}

function sheetInvoiceEntry(r) {
  const qty = Math.max(1, Number(r.items) || 1);
  const price = Math.round((r.amount / qty) * 100) / 100;
  // Settings -> All PF: every row is PF, even with MOP empty or already GCASH / COD.
  const pf = S.payDefault === 'pf' || /\bPF\b/i.test(r.mop) || /^PF$/i.test(r.order.trim());
  let off = pf ? Number(pfDiscount(price)) || 0 : 0;
  if (pf && !off && r.deduction > 0) off = Math.round((r.deduction / qty) * 100) / 100;
  return { qty, price, pf, off: off > 0 && off < price ? off : 0 };
}
function invoiceBuyers(period) {
  const map = new Map();
  const add = (key, username, displayName) => {
    if (!map.has(key)) map.set(key, { key, username, displayName, items: [], earlier: [], sheetDp: 0, sheetDpDates: [] });
    return map.get(key);
  };
  if (invFromMonth()) return monthInvoiceBuyers(add, map);
  if (invFromSheet()) {
    for (const r of INV_SHEET.rows) {
      const key = handleKey(r.username || r.name);
      if (!key) continue;
      // The daily tab is the source of truth: only rows still to pay are billed. Anything in PAID
      // (YES, a date…) or a real ORDER ID (already checked out) means it is not billed again.
      // "PF" alone in ORDER ID is a reservation, still to pay.
      // A PERSONAL row (ordered by message, not mined on the live) is billed too until it is paid.
      const billable = (dashStatus(r) === 'unpaid' || personalToPay(r)) && !r.paid.trim();
      if (INV_SHEET.hasDp) {
        // DP column: the downpayment on a row still to pay comes off the total. The row's item is still billed.
        if (billable && r.dp > 0) add(key, r.username || r.name, r.name).sheetDp += r.dp;
      } else if (/\bDP\b|DOWN\s*PAY/i.test(r.order) && r.amount > 0) {
        // Older sheets without a DP column: a row with DP in ORDER ID is the downpayment itself.
        add(key, r.username || r.name, r.name).sheetDp += r.amount;
        continue;
      }
      if (!billable) continue;
      const b = add(key, r.username || r.name, r.name);
      (b.sheetItems ||= []).push(sheetInvoiceEntry(r));
    }
    // A buyer with a DP but nothing to bill in this tab is left out.
    for (const [key, b] of map) if (!b.sheetItems) map.delete(key);
    const tab = INV_SHEET.tab;
    for (const b of map.values()) {
      // Proof photos still come from this app's stickers for the same live day.
      b.items = ledger.filter((r) => !r.reprint && handleKey(r.username) === b.key && liveTabFor(new Date(ledgerTime(r))) === tab);
    }
    if ($('invUnpaid')?.checked && !UNPAID.error) {
      for (const row of UNPAID.rows) {
        if (row.tab === tab) continue;
        const key = handleKey(row.username);
        if (!key) continue;
        const eb = add(key, row.username, row.name);
        eb.earlier.push(row);
        if (row.dp > 0) eb.sheetDp += row.dp; // DP column on an earlier unpaid row
      }
    }
    return [...map.values()];
  }
  const records = invoiceRecords(period);
  for (const r of records.slice().reverse()) { // oldest first, in the order mined
    const key = handleKey(r.username);
    if (key) add(key, r.username, r.displayName).items.push(r);
  }
  const covered = new Set(records.map((r) => liveTabFor(new Date(ledgerTime(r)))));
  // DP rows in the tabs of the printed stickers: their items are in the list above, so the DP comes off.
  // (DP rows in earlier tabs are already left out of the unpaid section.)
  if (!UNPAID.error) {
    for (const row of UNPAID.dp) {
      const b = map.get(handleKey(row.username));
      if (!b || !covered.has(row.tab)) continue;
      b.sheetDp += row.amount;
      if (row.date && !b.sheetDpDates.includes(row.date)) b.sheetDpDates.push(row.date);
    }
  }
  if ($('invUnpaid')?.checked && !UNPAID.error) {
    // Tabs already covered by the printed stickers above are skipped, so nothing is counted twice.
    for (const row of UNPAID.rows) {
      if (covered.has(row.tab)) continue;
      const key = handleKey(row.username);
      if (!key) continue;
      const eb = add(key, row.username, row.name);
      eb.earlier.push(row);
      if (row.dp > 0) eb.sheetDp += row.dp; // DP column on an earlier unpaid row
    }
  }
  return [...map.values()];
}
const peso = (n) => money(Number(n || 0).toLocaleString());
const itemsWord = (n) => `${n} ${n === 1 ? 'item' : 'items'}`;
/** "5 items x ₱100 = ₱500" lines; PF items are their own line. */
function priceLines(entries) {
  const groups = new Map();
  for (const e of entries) {
    const key = `${e.price}|${e.pf ? 'pf' : ''}`;
    if (!groups.has(key)) groups.set(key, { price: e.price, pf: e.pf, qty: 0 });
    groups.get(key).qty += e.qty;
  }
  // Highest price first; "(PF)" only when the invoice mixes PF and non-PF items.
  const all = [...groups.values()].sort((a, b) => b.price - a.price || Number(b.pf) - Number(a.pf));
  const mixed = all.some((g) => g.pf) && all.some((g) => !g.pf);
  const lines = all.map((g) => `${itemsWord(g.qty)} x ${peso(g.price)}${mixed && g.pf ? ' (PF)' : ''} = ${peso(g.price * g.qty)}`);
  // "PF discount (2 items x ₱20): -₱40", or "(3 items)" when the discounts differ.
  const disc = entries.filter((e) => e.off > 0);
  if (disc.length) {
    const qty = disc.reduce((s, e) => s + e.qty, 0);
    const amount = disc.reduce((s, e) => s + e.qty * e.off, 0);
    const same = disc.every((e) => e.off === disc[0].off);
    lines.push(`PF discount (${itemsWord(qty)}${same ? ` x ${peso(disc[0].off)}` : ''}): -${peso(amount)}`);
  }
  return lines;
}
/** The PF discount behind a PF price, using Settings: the discount d where the regular price (PF price + d) gets d off. */
function guessPfOff(pfPrice) {
  const text = String(S.pfDiscounts || '').trim();
  if (!pfPrice || !text) return 0;
  const offs = /^\d+$/.test(text) ? [Number(text)]
    : [...new Set(text.split(/[,;\n]+/).map((r) => Number(r.split('=')[1])).filter((n) => n > 0))].sort((a, b) => a - b);
  return offs.find((d) => pfDiscount(pfPrice + d) === d) || 0;
}
/** Downpayment for this buyer: what was typed in the invoice, otherwise the DP rows found in the sheet. */
function dpFor(b) {
  const typed = INV_DP[b.key];
  if (typed !== undefined && String(typed).trim() !== '') return Math.max(0, Number(typed) || 0);
  return b.sheetDp || 0;
}
function invoiceTotals(b) {
  // PF items show their regular price; the PF discount from Settings is its own line.
  const now = b.sheetItems || b.items.map((r) => {
    // Older stickers did not save PF: a comment with "PF" (such as "100 PF") still counts as PF.
    const pf = r.pf ?? isPfComment(r.comment);
    let printed = Number(r.price || 0);
    // A sticker printed at ₱0: the price comes from the comment (such as "100" or "L180") when it can.
    const fromComment = !printed ? Number(commentPrice(String(r.comment || ''), 0)) || 0 : 0;
    if (fromComment) {
      const off = pf ? pfDiscount(fromComment) : 0;
      return { qty: r.quantity || 1, price: fromComment, pf, off: off && off < fromComment ? off : 0 };
    }
    // Stickers printed before the discount was saved: work it out from Settings → PF discount.
    const off = !pf ? 0 : r.pfDiscount === undefined ? guessPfOff(printed) : Number(r.pfDiscount) || 0;
    const regular = pf && off ? Number(r.codPrice) || printed + off : printed;
    return { qty: r.quantity || 1, price: regular, pf, off };
  });
  const earlier = b.earlier.map((r) => ({ qty: r.items || 1, price: r.price, pf: false, tab: r.tab, date: r.date }));
  const sum = (list) => list.reduce((s, e) => s + e.qty * (e.price - (e.off || 0)), 0);
  const count = (list) => list.reduce((s, e) => s + e.qty, 0);
  const total = sum(now) + sum(earlier);
  const dp = Math.min(total, dpFor(b));
  return { now, earlier, nowTotal: sum(now), earlierTotal: sum(earlier), count: count(now) + count(earlier), total, dp, balance: total - dp };
}
function invoiceText(b) {
  const t = invoiceTotals(b);
  const proofs = b.items.map((r) => r.proofUrl).filter(Boolean);
  const out = [`@${String(b.username || '').replace(/^@+/, '')}${b.displayName && b.displayName !== b.username ? ` (${b.displayName})` : ''}`];
  if (invFromMonth()) {
    out.push(`Items to pay (${invMonthName()}): ${t.count}`);
    for (const date of [...new Set(t.now.map((e) => e.date))]) {
      out.push('', `${date}:`, ...priceLines(t.now.filter((e) => e.date === date)).map((l) => `  ${l}`));
    }
  } else if (!t.earlier.length) {
    out.push(`${invFromSheet() ? 'Items to pay' : 'Items mined'}: ${t.count}`, '', ...priceLines(t.now));
  } else {
    out.push(`Items to pay: ${t.count}`);
    if (t.now.length) out.push('', `This live (${itemsWord(t.now.reduce((s, e) => s + e.qty, 0))}):`, ...priceLines(t.now), `Subtotal: ${peso(t.nowTotal)}`);
    out.push('', 'Unpaid from earlier lives:');
    // Newest day first, one block per day.
    const days = [...new Set(t.earlier.map((e) => e.tab))].sort((a, b) => (b.slice(2) + b.slice(0, 2)).localeCompare(a.slice(2) + a.slice(0, 2)));
    for (const tab of days) {
      const list = t.earlier.filter((e) => e.tab === tab);
      out.push(`${list[0].date || tab}:`, ...priceLines(list).map((l) => `  ${l}`));
    }
    out.push(`Subtotal: ${peso(t.earlierTotal)}`);
  }
  out.push('', `TOTAL: ${peso(t.total)}`);
  if (t.dp > 0) out.push(`Less downpayment (DP): -${peso(t.dp)}`, `BALANCE: ${peso(t.balance)}`);
  if (proofs.length) out.push('', 'Proof photos:', ...proofs);
  return out.join('\n');
}
function renderInvoice(selectKey) {
  const period = $('invPeriod').value;
  const all = invoiceBuyers(period).sort((a, b) => a.key.localeCompare(b.key));
  // Search box: part of the username or name, such as "cene" for @cenebu.
  const q = handleKey($('invSearch').value);
  const buyers = q ? all.filter((b) => b.key.includes(q) || String(b.displayName || '').toLowerCase().includes(q)) : all;
  const pick = $('invBuyer');
  const keep = selectKey ?? pick.value;
  pick.replaceChildren(...buyers.map((b) => {
    const t = invoiceTotals(b);
    return el('option', { value: b.key, text: `@${b.username.replace(/^@+/, '')} · ${itemsWord(t.count)} · ${peso(t.balance)}${t.dp ? ' (after DP)' : ''}${t.earlier.length ? ' · has unpaid' : ''}` });
  }));
  if (buyers.some((b) => b.key === keep)) pick.value = keep;
  const buyerInv = buyers.find((b) => b.key === pick.value);
  $('invText').value = buyerInv ? invoiceText(buyerInv) : '';
  INV_CUR = buyerInv || null;
  if (document.activeElement !== $('invDp')) $('invDp').value = buyerInv && INV_DP[buyerInv.key] !== undefined ? INV_DP[buyerInv.key] : (buyerInv?.sheetDp || '');
  $('invDpHint').textContent = !buyerInv ? ''
    : buyerInv.sheetDp ? `From the sheet: DP ${peso(buyerInv.sheetDp)}${buyerInv.sheetDpDates.length ? ` (${buyerInv.sheetDpDates.join(', ')})` : ''}. Change it if different; clear it for no DP.`
      : 'Type the amount if this buyer already paid a downpayment.';
  $('invEmpty').hidden = buyers.length > 0;
  $('invEmpty').textContent = all.length ? 'No buyer matches that search.'
    : invFromMonth() ? (INV_MONTH.loading ? `Reading ${invMonthName()}…` : INV_MONTH.error ? '' : `No rows to bill in ${invMonthName()}.`)
    : !invFromSheet() ? 'No printed stickers in this period.'
      : INV_SHEET.loading ? 'Reading the daily tab…' : `No rows to bill in tab ${INV_SHEET.tab || $('invTab').value}.`;
  $('invCount').textContent = q ? `${buyers.length} of ${plural(all.length, 'buyer')}` : plural(all.length, 'buyer');
  renderUnpaidStatus();
  renderInvoiceSheetStatus();
}
/** Show the daily tab picker (sheet) or the period picker (ledger). */
function renderInvoiceSource() {
  const sheet = invFromSheet(), month = invFromMonth();
  $('invTabWrap').hidden = !sheet;
  $('invMonthWrap').hidden = !month;
  $('invSheetStatus').hidden = !sheet && !month;
  $('invPeriodWrap').hidden = sheet || month;
  // A whole month already holds the earlier lives.
  $('invUnpaidWrap').hidden = month;
  $('invUnpaidStatus').hidden = month;
  if (month) renderInvoiceMonthPick();
  $('invSub').textContent = month
    ? 'Everything still unpaid in one month, from your Google Sheet, grouped by day. Copy and send to the buyer.'
    : sheet
    ? 'From the daily tab of your Google Sheet: fix a wrong or double print in the sheet, then refresh. Copy and send to the buyer.'
    : 'From the Printed Stickers Ledger of this app (reprints not counted). Copy and send to the buyer.';
}
async function refreshUnpaidAndRender(force) {
  await loadUnpaid(force);
  renderInvoice();
}
function openInvoice(username, month) {
  $('invoiceModal').hidden = false;
  $('invSearch').value = '';
  $('invUnpaid').checked = Boolean(S.invIncludeUnpaid);
  $('invSource').value = ['ledger', 'month'].includes(S.invSource) ? S.invSource : 'sheet';
  if (month) {
    $('invSource').value = 'month';
    INV_MONTH.pick = month === monthKey(liveDayStart()) ? '' : month;
  }
  const pick = $('invTab');
  const keep = pick.value;
  pick.replaceChildren(...dashTabs().map((t, i) => el('option', { value: t, text: i === 0 ? `${t} (this live day)` : t })));
  if (keep && [...pick.options].some((o) => o.value === keep)) pick.value = keep;
  renderInvoiceSource();
  const sel = username ? handleKey(username) : undefined;
  renderInvoice(sel);
  Promise.all([loadUnpaid(true), invFromSheet() ? loadInvoiceSheet(true) : invFromMonth() ? loadInvoiceMonth() : null]).then(() => renderInvoice(sel));
  drawIcons();
}
async function copyText(text, what) {
  if (!text.trim()) { toast('Nothing to copy', 'No mined items for this buyer in that period.', 'info'); return; }
  try { await navigator.clipboard.writeText(text); }
  catch { $('invText').select(); document.execCommand('copy'); }
  toast(`Copied ${what}`, 'Paste it in the buyer\'s chat and send.');
}
$('ledgerInvoice').addEventListener('click', () => { openInvoice(); setTimeout(() => $('invSearch').focus(), 50); });
$('invPeriod').addEventListener('change', () => renderInvoice());
$('invSource').addEventListener('change', () => {
  S.invSource = $('invSource').value;
  saveSettings();
  renderInvoiceSource();
  renderInvoice();
  if (invFromSheet()) loadInvoiceSheet(false).then(() => renderInvoice());
  if (invFromMonth()) reloadInvoiceMonth();
});
$('invMonth').addEventListener('change', () => {
  INV_MONTH.pick = $('invMonth').value === monthKey(liveDayStart()) ? '' : $('invMonth').value;
  renderInvoiceMonthPick();
  reloadInvoiceMonth();
});
$('invMonthRefresh').addEventListener('click', reloadInvoiceMonth);
$('invMonthSheet').addEventListener('change', () => {
  const key = monthKey(invMonthStart());
  const links = { ...(S.monthSheets || {}) };
  const link = $('invMonthSheet').value.trim();
  if (link) links[key] = link; else delete links[key];
  S.monthSheets = links;
  saveSettings();
  reloadInvoiceMonth();
});
$('invTab').addEventListener('change', () => { INV_SHEET = { tab: '', rows: [], loading: true, error: '', at: 0 }; renderInvoice(); loadInvoiceSheet(true).then(() => renderInvoice()); });
$('invTabRefresh').addEventListener('click', () => loadInvoiceSheet(true).then(() => renderInvoice()));
$('invBuyer').addEventListener('change', () => renderInvoice());
$('invSearch').addEventListener('input', () => renderInvoice(''));
$('invUnpaid').addEventListener('change', () => {
  S.invIncludeUnpaid = $('invUnpaid').checked;
  saveSettings();
  refreshUnpaidAndRender(true);
});
$('invUnpaidRefresh').addEventListener('click', () => loadUnpaid(true).then(() => renderInvoice()));
$('invDp').addEventListener('input', () => {
  if (!INV_CUR) return;
  INV_DP[INV_CUR.key] = $('invDp').value;
  // Clearing the box means no DP for this buyer, even if the sheet has one.
  if ($('invDp').value.trim() === '') INV_DP[INV_CUR.key] = '0';
  $('invText').value = invoiceText(INV_CUR);
});
$('invCopy').addEventListener('click', () => copyText($('invText').value, 'invoice'));
$('invCopyAll').addEventListener('click', () => {
  const all = invoiceBuyers($('invPeriod').value).sort((a, b) => a.key.localeCompare(b.key)).map(invoiceText).join('\n\n— — — — —\n\n');
  copyText(all, 'all invoices');
});

/* ---------- Paid, not checked out yet: buyers who paid (PAID = YES) but have no order number ---------- */
// Read from the daily tabs of the last 14 live days (the sheet is the source of truth).
// Not checked out = ORDER ID empty (or just "PF", a reservation) and DONE CO empty or NO.
// JJ, FREE, PERSONAL, CANCELLED and RTS rows are left out (dashStatus is not 'paid' for them).
var PAIDCO = { rows: [], tabsRead: [], failed: [], loading: false, error: '', at: 0 };
const PAIDCO_NOTE = 'Payment received, thank you! Please check out your items on TikTok Shop so we can ship them.';
function paidNotCheckedOut(r) {
  if (!r.tab || dashStatus(r) !== 'paid') return false;
  const order = String(r.order || '').trim();
  if (order && !/^PF$/i.test(order)) return false; // an order number (or anything else) = checked out
  const done = String(r.done || '').trim();
  return !done || /^NO/i.test(done); // DONE CO says YES once checked out
}
async function loadPaidCo() {
  const id = sheetId();
  if (!id) { PAIDCO = { ...PAIDCO, rows: [], error: 'Add the Google Sheet link in Settings first.' }; return; }
  PAIDCO.loading = true;
  renderPaidCo();
  try {
    const response = await fetch(`/api/sheet/month?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(dashTabs().join(','))}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    if (!data.found) throw new Error(data.error || 'Could not read the daily tabs.');
    PAIDCO = { rows: (data.rows || []).filter(paidNotCheckedOut), tabsRead: data.tabsRead || [], failed: data.failed || [], loading: false, error: '', at: Date.now() };
  } catch (err) {
    PAIDCO = { ...PAIDCO, rows: [], loading: false, error: oldServerHint(err) };
  }
}
function paidCoBuyers() {
  const map = new Map();
  for (const r of PAIDCO.rows) {
    const key = handleKey(r.username || r.name);
    if (!key) continue;
    if (!map.has(key)) map.set(key, { key, username: r.username || r.name, displayName: r.name, entries: [] });
    map.get(key).entries.push({ ...sheetInvoiceEntry(r), tab: r.tab, date: r.date });
  }
  for (const b of map.values()) {
    b.count = b.entries.reduce((s, e) => s + e.qty, 0);
    b.total = b.entries.reduce((s, e) => s + e.qty * (e.price - (e.off || 0)), 0);
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
}
// Newest daily tab first (tab names are DDMM).
const tabNewestFirst = (a, b) => (b.slice(2) + b.slice(0, 2)).localeCompare(a.slice(2) + a.slice(0, 2));
function paidCoText(b) {
  const out = [`@${String(b.username || '').replace(/^@+/, '')}${b.displayName && b.displayName !== b.username ? ` (${b.displayName})` : ''}`];
  out.push(`PAID, NOT CHECKED OUT YET: ${itemsWord(b.count)}`, '');
  const tabs = [...new Set(b.entries.map((e) => e.tab))].sort(tabNewestFirst);
  for (const tab of tabs) {
    const list = b.entries.filter((e) => e.tab === tab);
    out.push(`${list[0].date || tab}:`, ...priceLines(list).map((l) => `  ${l}`));
  }
  out.push('', `TOTAL PAID: ${peso(b.total)}`);
  const note = String(S.paidCoNote ?? PAIDCO_NOTE).trim();
  if (note) out.push('', note);
  return out.join('\n');
}
function renderPaidCo(selectKey) {
  if ($('paidCoModal').hidden) return;
  $('paidCoStatus').textContent = PAIDCO.loading ? 'Reading the sheet…'
    : PAIDCO.error ? PAIDCO.error
      : PAIDCO.at ? `Checked ${plural(PAIDCO.tabsRead.length, 'daily tab')} (last 14 days)${PAIDCO.failed.length ? ` · could not read ${PAIDCO.failed.join(', ')}, refresh` : ''} · read ${new Date(PAIDCO.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Listed: PAID = YES, ORDER ID empty (or PF), DONE CO empty or NO.` : '';
  const all = paidCoBuyers();
  const q = handleKey($('paidCoSearch').value);
  const buyers = q ? all.filter((b) => b.key.includes(q) || String(b.displayName || '').toLowerCase().includes(q)) : all;
  const pick = $('paidCoBuyer');
  const keep = selectKey ?? pick.value;
  pick.replaceChildren(...buyers.map((b) => el('option', { value: b.key, text: `@${b.username.replace(/^@+/, '')} · ${itemsWord(b.count)} · ${peso(b.total)} paid · ${[...new Set(b.entries.map((e) => e.tab))].sort(tabNewestFirst).join(', ')}` })));
  if (buyers.some((b) => b.key === keep)) pick.value = keep;
  const cur = buyers.find((b) => b.key === pick.value);
  $('paidCoText').value = cur ? paidCoText(cur) : '';
  $('paidCoEmpty').hidden = buyers.length > 0 || PAIDCO.loading;
  $('paidCoEmpty').textContent = all.length ? 'No buyer matches that search.' : PAIDCO.error ? '' : 'Nobody is waiting to check out. Everyone who paid has an order number. 🎉';
  $('paidCoCount').textContent = q ? `${buyers.length} of ${plural(all.length, 'buyer')}` : plural(all.length, 'buyer');
  $('paidCoSum').textContent = all.length ? `${itemsWord(all.reduce((s, b) => s + b.count, 0))} · ${peso(all.reduce((s, b) => s + b.total, 0))} paid, waiting for checkout` : '';
}
function openPaidCo() {
  $('paidCoModal').hidden = false;
  $('paidCoSearch').value = '';
  $('paidCoNote').value = S.paidCoNote ?? PAIDCO_NOTE;
  renderPaidCo();
  loadPaidCo().then(() => renderPaidCo());
  drawIcons();
  setTimeout(() => $('paidCoSearch').focus(), 50);
}
async function copyPaidCo(text, what) {
  if (!text.trim()) { toast('Nothing to copy', 'No paid buyers waiting to check out.', 'info'); return; }
  try { await navigator.clipboard.writeText(text); }
  catch { $('paidCoText').select(); document.execCommand('copy'); }
  toast(`Copied ${what}`, 'Paste it in the buyer\'s chat and send.');
}
$('ledgerPaidCo').addEventListener('click', openPaidCo);
$('paidCoRefresh').addEventListener('click', () => loadPaidCo().then(() => renderPaidCo()));
$('paidCoBuyer').addEventListener('change', () => renderPaidCo());
$('paidCoSearch').addEventListener('input', () => renderPaidCo(''));
$('paidCoNote').addEventListener('input', () => {
  S.paidCoNote = $('paidCoNote').value;
  saveSettings();
  renderPaidCo();
});
$('paidCoCopy').addEventListener('click', () => copyPaidCo($('paidCoText').value, 'message'));
$('paidCoCopyAll').addEventListener('click', () => copyPaidCo(paidCoBuyers().map(paidCoText).join('\n\n— — — — —\n\n'), 'all buyers'));

/* ---------- Screenshot proof: the sticker QR opens a picture of the live when the buyer was pinned ---------- */
// Settings -> Sticker QR code destination -> Screenshot Proof. Once per app start, click the header
// button and pick the window or tab showing the live. On each pin, one frame is captured, captioned with
// the buyer, comment, price and time, saved to Google Drive by the daily tab script, and the sticker QR
// opens it. If anything fails, the sticker prints with the normal QR instead.
var PROOF = { stream: null, video: null, starting: false, lastError: '' };
// The tab shared for each platform is remembered separately (TikTok and Facebook), so switching
// TIKTOK LIVE / FB LIVE shows the right live without picking the tab again. PROOF.stream and
// PROOF.video follow the platform that is on screen, so the proof screenshot matches the live.
var LIVE_BY_PLATFORM = { tiktok: null, facebook: null };
function proofOn() { return S.qrType === 'proof'; }
const PROOF_WAIT_MS = 12000;

function renderProofBtn() {
  // The first call happens before the live panel code below is ready.
  if (typeof renderLiveView === 'function' && PROOF && LIVE_BY_PLATFORM) renderLiveView();
  const btn = $('proofBtn');
  if (!btn || !PROOF) return;
  btn.hidden = !proofOn();
  const live = Boolean(PROOF.stream);
  btn.classList.toggle('pink', !live);
  $('proofText').textContent = live ? 'Proof: ON' : 'Proof: choose live window';
  btn.title = live ? 'Screenshots are being taken of the window you picked. Click to pick another window.' : 'Click and pick the window or tab that shows your live.';
  const status = $('proofStatus');
  if (status) {
    status.textContent = !S.sheetWriteUrl.trim() ? 'Needs the Daily tab script link (Live Connection) to save screenshots.'
      : live ? `Capturing the window you picked${S.proofCrop ? ', cropped to the live' : ' (whole window)'}. Each pinned buyer gets a screenshot.`
        : 'Not capturing yet. Click "Proof: choose live window" at the top (needed each time the app opens).';
  }
}

async function startProofCapture() {
  if (PROOF.starting) return;
  PROOF.starting = true;
  try {
    const plat = S.platform === 'facebook' ? 'facebook' : 'tiktok';
    const previous = LIVE_BY_PLATFORM[plat];
    if (previous?.stream) previous.stream.getTracks().forEach((t) => t.stop());
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
    const video = previous?.video || el('video', { muted: '', playsinline: '', style: 'position:fixed;left:-9999px;top:0;width:320px;height:180px;opacity:0;pointer-events:none' });
    video.muted = true;
    video.srcObject = stream;
    if (!video.isConnected) document.body.append(video);
    await video.play().catch(() => {});
    PROOF.stream = stream;
    PROOF.video = video;
    LIVE_BY_PLATFORM[plat] = { stream, video };
    PROOF.smallWarned = false; // a new window: warn again if it is too small
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (LIVE_BY_PLATFORM[plat]?.stream === stream) LIVE_BY_PLATFORM[plat] = null;
      if (PROOF.stream === stream) PROOF.stream = null;
      renderProofBtn();
      toast('Screenshot proof stopped', 'The shared window was closed or sharing was stopped. Click "Proof" at the top to pick it again.', 'info', 8000);
    });
    toast(proofOn() ? 'Screenshot proof ON' : 'Live screen ON', !proofOn() ? 'Click Crop on the live screen to show only the part you need.' : S.proofCrop ? 'Using your saved crop. Click Crop live area in Settings to change it.' : 'Now drag a box around the live video.');
    if (proofOn() && !S.proofCrop) setTimeout(openCrop, 400);
  } catch (err) {
    if (err?.name !== 'NotAllowedError') toast('Could not capture the window', err?.message || String(err), 'error', 8000);
  } finally {
    PROOF.starting = false;
    renderProofBtn();
  }
}

/** One frame of the live, with a caption bar so the picture explains itself. */
function captureProofImage(b) {
  const video = PROOF.video;
  if (!PROOF.stream || !video || !video.videoWidth) return null;
  const c = S.proofCrop;
  const sx = c ? c.x * video.videoWidth : 0;
  const sy = c ? c.y * video.videoHeight : 0;
  const sw = c ? c.w * video.videoWidth : video.videoWidth;
  const sh = c ? c.h * video.videoHeight : video.videoHeight;
  // Up to 1280 px on the long side (a phone mirror is tall), never enlarged: a small window stays small.
  const scale = Math.min(1, 1280 / Math.max(sw, sh));
  if (Math.max(sw, sh) < 800 && !PROOF.smallWarned) {
    PROOF.smallWarned = true;
    toast('Proof picture will be blurry', `The live area is only ${Math.round(sw)}×${Math.round(sh)} pixels. Make the live window (or the iPhone mirroring window) bigger, then click Crop live area again.`, 'info', 10000);
  }
  const w = Math.max(320, Math.round(sw * scale));
  const h = Math.round(sh * (w / sw));
  const bar = 92;
  const canvas = el('canvas', { width: w, height: h + bar });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, h, w, bar);
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'top';
  const user = `@${String(b.username || '').replace(/^@+/, '')}`;
  const line1 = `${user}${b.displayName && b.displayName !== b.username ? ` (${b.displayName})` : ''}  •  ${b.pf ? 'PF ' : ''}${money(Number(b.price || 0).toLocaleString())}`;
  const line2 = `Comment: “${String(b.comment || '').slice(0, 80)}”`;
  const line3 = `${Label.formatDate(new Date(), 'full_date')}  •  ${S.hostHandle || ''}`;
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText(line1, 12, h + 8, w - 24);
  ctx.font = '20px Arial, sans-serif';
  ctx.fillText(line2, 12, h + 38, w - 24);
  ctx.fillStyle = '#BBBBBB';
  ctx.font = '16px Arial, sans-serif';
  ctx.fillText(line3, 12, h + 66, w - 24);
  return canvas.toDataURL('image/jpeg', 0.9);
}

/** Proof picture with no live screenshot: the pinned comment, buyer, price and time on one card. */
function commentProofImage(b) {
  const w = 720, h = 460;
  const canvas = el('canvas', { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, w, 78);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText('LIVE PROOF', 24, 39, w / 2);
  ctx.textAlign = 'right';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.fillText(S.hostHandle || '', w - 24, 39, w / 2 - 40);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const user = `@${String(b.username || '').replace(/^@+/, '')}`;
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 40px Arial, sans-serif';
  ctx.fillText(user, 24, 104, w - 48);
  if (b.displayName && b.displayName !== b.username && b.displayName !== user) {
    ctx.fillStyle = '#555555';
    ctx.font = '26px Arial, sans-serif';
    ctx.fillText(b.displayName, 24, 154, w - 48);
  }
  ctx.fillStyle = '#F2F2F2';
  ctx.fillRect(24, 200, w - 48, 110);
  ctx.fillStyle = '#111111';
  ctx.font = '22px Arial, sans-serif';
  ctx.fillText('Comment:', 40, 212);
  ctx.font = 'bold 34px Arial, sans-serif';
  ctx.fillText(`“${String(b.comment || '').slice(0, 60)}”`, 40, 248, w - 80);
  ctx.font = 'bold 46px Arial, sans-serif';
  ctx.fillText(`${b.pf ? 'PF ' : ''}${money(Number(b.price || 0).toLocaleString())}`, 24, 334, w - 48);
  ctx.fillStyle = '#555555';
  ctx.font = '24px Arial, sans-serif';
  ctx.fillText(`Pinned on live: ${Label.formatDate(new Date(b.timestamp || Date.now()), 'full_date')}`, 24, 404, w - 48);
  return canvas.toDataURL('image/jpeg', 0.9);
}

/** Starts the screenshot and upload for a newly pinned buyer; the print waits for the link (up to 12 s). */
function attachProof(b) {
  if (!proofOn() || !b || b.proofPromise || b.proofUrl) return b;
  if (S.printerConnectionMode === 'demo' || !S.sheetWriteUrl.trim()) return b;
  let image;
  try { image = captureProofImage(b); } catch (err) { console.error(err); }
  if (!image) {
    // No live window is being captured (always so on the phone app, or after a refresh on the laptop):
    // the proof is a picture of the pinned comment instead, so the QR still says LIVE PROOF, never FB PAGE.
    try { image = commentProofImage(b); } catch (err) { console.error(err); }
    if (!image) return b;
    if (!window.PHONE_APP && !PROOF.cardWarned) {
      PROOF.cardWarned = true;
      toast('Proof: comment picture only', 'No live window picked, so the QR opens a picture of the comment. Click "Proof: choose live window" at the top for a screenshot of the live.', 'info', 8000);
    }
  }
  const stamp = new Date();
  const pad = (v) => String(v).padStart(2, '0');
  const name = `${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())} ${String(b.username || '').replace(/^@+/, '')}.jpg`;
  b.proofPromise = fetch('/api/sheet/proof', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: S.sheetWriteUrl, name, image: image.split(',')[1] }),
  }).then((r) => r.json()).then((result) => {
    if (!result?.ok || !result.id) throw new Error(result?.error || 'No link came back.');
    b.proofUrl = `https://drive.google.com/open?id=${result.id}`;
    PROOF.lastError = '';
    // The preview window may already be open with the normal QR: redraw it with the proof QR.
    if (pending && pending.proofPromise === b.proofPromise && !$('previewModal').hidden) {
      pending.proofUrl = b.proofUrl;
      renderPreview();
    }
    return b.proofUrl;
  }).catch((err) => {
    PROOF.lastError = err?.message || String(err);
    if (!/version 5/i.test(PROOF.lastError)) log(`proof upload failed: ${PROOF.lastError}`);
    toast('Screenshot proof not saved', `${PROOF.lastError} The sticker prints with the normal QR.`, 'error', 8000);
    return '';
  });
  return b;
}

/** Called right before drawing a label to print. */
async function waitForProof(b) {
  if (!b || b.proofUrl || !b.proofPromise) return;
  const url = await Promise.race([b.proofPromise, new Promise((r) => setTimeout(() => r(''), PROOF_WAIT_MS))]);
  if (url) b.proofUrl = url;
}

$('proofBtn').addEventListener('click', startProofCapture);
$('proofPickBtn')?.addEventListener('click', startProofCapture);
renderProofBtn();

/* ---------- Screenshot proof: crop to the live video only ---------- */
// After a window is picked, drag a box around the live video. Saved as fractions of the window
// (Settings key proofCrop), so it still fits if the window is resized.
var CROP = { frame: null, sel: null, start: null };
function grabFullFrame(src) {
  const video = src || PROOF.video;
  if ((!src && !PROOF.stream) || !video || !video.videoWidth) return null;
  const canvas = el('canvas', { width: video.videoWidth, height: video.videoHeight });
  canvas.getContext('2d').drawImage(video, 0, 0);
  return canvas;
}
async function openCrop(target) {
  // The live screen on the page has its own crop, so the screenshot proof is not changed by it.
  CROP.key = target === 'read' ? 'fbReadCrop' : target === 'view' ? (S.platform === 'facebook' ? 'liveViewCropFb' : 'liveViewCrop') : 'proofCrop';
  const readKey = CROP.key === 'fbReadCrop';
  $('cropTitle').textContent = readKey ? 'Set the comments area' : 'Crop the live area';
  $('cropHint').textContent = readKey ? 'Drag a box around the Facebook comments only (names and comments, not the video). The app reads this box. Saved for next time.' : 'Drag a box around the live video. Only that part goes in each screenshot. Saved for next time.';
  const srcEntry = readKey ? LIVE_BY_PLATFORM.facebook : { stream: PROOF.stream, video: PROOF.video };
  if (!srcEntry?.stream) { toast('Pick the live window first', readKey ? 'Click "Show live" and pick the Facebook live tab.' : 'Click "Proof: choose live window" at the top.', 'info'); return; }
  for (let i = 0; i < 20 && !srcEntry.video?.videoWidth; i++) await new Promise((r) => setTimeout(r, 150));
  CROP.frame = grabFullFrame(readKey ? srcEntry.video : undefined);
  if (!CROP.frame) { toast('Could not see the window yet', 'Try Crop again in a moment.', 'error'); return; }
  CROP.sel = S[CROP.key] ? { ...S[CROP.key] } : null;
  $('settingsModal').hidden = true; // so the crop window is not hidden behind Settings
  $('cropModal').hidden = false;
  drawCrop();
  drawIcons();
}
function drawCrop() {
  const c = $('cropCanvas');
  const f = CROP.frame;
  if (!c || !f) return;
  c.width = f.width;
  c.height = f.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(f, 0, 0);
  const s = CROP.sel;
  if (!s) return;
  const x = s.x * f.width, y = s.y * f.height, w = s.w * f.width, h = s.h * f.height;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, f.width, y);
  ctx.fillRect(0, y + h, f.width, f.height - y - h);
  ctx.fillRect(0, y, x, h);
  ctx.fillRect(x + w, y, f.width - x - w, h);
  ctx.strokeStyle = '#FBBF24';
  ctx.lineWidth = Math.max(2, f.width / 300);
  ctx.strokeRect(x, y, w, h);
}
function cropPoint(e) {
  const r = $('cropCanvas').getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
}
$('cropCanvas').addEventListener('pointerdown', (e) => {
  CROP.start = cropPoint(e);
  CROP.sel = { ...CROP.start, w: 0, h: 0 };
  $('cropCanvas').setPointerCapture(e.pointerId);
});
$('cropCanvas').addEventListener('pointermove', (e) => {
  if (!CROP.start) return;
  const p = cropPoint(e);
  CROP.sel = { x: Math.min(p.x, CROP.start.x), y: Math.min(p.y, CROP.start.y), w: Math.abs(p.x - CROP.start.x), h: Math.abs(p.y - CROP.start.y) };
  drawCrop();
});
$('cropCanvas').addEventListener('pointerup', () => {
  CROP.start = null;
  if (CROP.sel && (CROP.sel.w < 0.03 || CROP.sel.h < 0.03)) CROP.sel = null;
  drawCrop();
});
$('cropSave').addEventListener('click', () => {
  if (!CROP.sel) { toast('Drag a box around the live first', 'Or click "Use whole window".', 'info'); return; }
  const r = (v) => Math.round(v * 10000) / 10000;
  S[CROP.key] = { x: r(CROP.sel.x), y: r(CROP.sel.y), w: r(CROP.sel.w), h: r(CROP.sel.h) };
  saveSettings();
  $('cropModal').hidden = true;
  toast('Crop saved', CROP.key === 'fbReadCrop' ? 'The app will read only the box you drew.' : CROP.key !== 'proofCrop' ? 'The live screen now shows only the box you drew.' : 'Screenshots now show only the box you drew.');
  if (CROP.key === 'fbReadCrop' && READ.startAfterCrop) { READ.startAfterCrop = false; startReading(); }
  renderProofBtn();
});
$('cropWhole').addEventListener('click', () => {
  // For the live screen, "whole window" must not fall back to the proof crop.
  S[CROP.key] = CROP.key !== 'proofCrop' ? { x: 0, y: 0, w: 1, h: 1 } : null;
  saveSettings();
  $('cropModal').hidden = true;
  toast('Whole window', CROP.key === 'fbReadCrop' ? 'The app will read the whole tab.' : CROP.key !== 'proofCrop' ? 'The live screen shows the whole window.' : 'Screenshots show the whole window.');
  if (CROP.key === 'fbReadCrop' && READ.startAfterCrop) { READ.startAfterCrop = false; startReading(); }
  renderProofBtn();
});
$('cropRefresh').addEventListener('click', () => { CROP.frame = grabFullFrame(CROP.key === 'fbReadCrop' ? LIVE_BY_PLATFORM.facebook?.video : undefined) || CROP.frame; drawCrop(); });
$('proofCropBtn').addEventListener('click', openCrop);

/* ---------- Live Dashboard: totals for one live day, read from its daily tab ---------- */
// Status of each row, from the sheet columns:
//  JJ        ORDER ID or PAID says JJ          (mined, not checked out: lost sale)
//  FREE      MOP or PAID says FREE, or ₱0       (freebie)
//  PERSONAL  ORDER ID or SOURCE says PERSONAL   (sold outside the live)
//  PAID      PAID says YES                      (money received; TOTAL = AMOUNT + EARNING - DEDUCTION)
//  CANCELLED / RTS in ORDER ID, MOP or PAID     (not counted)
//  WAITING   order number or DP in ORDER ID, PAID empty (checked out, payment not in yet)
//  UNPAID    no order number, PAID empty (also PF not paid yet)
/** A page answer instead of data means the app server was not restarted after an update. */
function oldServerHint(err) {
  const msg = err?.message || 'Could not read the sheet.';
  return /Unexpected token|not valid JSON|DOCTYPE/i.test(msg)
    ? 'The app server is out of date. Close the app and open Live Printer AUTO again.'
    : msg;
}
var DASH = { rows: [], capRows: null, capSource: '', tab: '', loading: false, error: '', at: 0, timer: null, view: 'day' };
function dashStatus(r) {
  const has = (v, w) => new RegExp(`\\b${w}\\b`, 'i').test(v);
  if (has(r.order, 'CANCELL?ED') || has(r.paid, 'CANCELL?ED') || has(r.mop, 'CANCELL?ED')) return 'cancelled';
  if (has(r.paid, 'RTS') || has(r.order, 'RTS') || has(r.mop, 'RTS')) return 'rts';
  if (has(r.order, 'JJ') || has(r.paid, 'JJ') || has(r.mop, 'JJ')) return 'jj';
  if (has(r.mop, 'FREE') || has(r.paid, 'FREE') || (!r.amount && !r.total)) return 'free';
  if (has(r.order, 'PERSONAL') || has(r.source, 'PERSONAL')) return 'personal';
  if (r.paid === 'YES') return 'paid';
  // Checked out = a real order number (or a downpayment). "PF" alone is a reservation not paid yet.
  if (/^\d{6,}$/.test(r.order.replace(/\s/g, '')) || has(r.order, 'DP')) return 'waiting';
  return 'unpaid';
}
const pesoX = (n) => `${Number(n) < 0 ? '-' : ''}${money(Math.abs(Number(n || 0)).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 }))}`;
/* ---------- Where each month's sales are ---------- */
// Each month has its own sales sheet with its daily tabs (DDMM). These are built in; a link typed in
// "Sheet link for this month" wins. June - October 2026 (and Nov 1-3) are the raw daily tabs kept in the app's
// sales history (history/sales-history-2026.json), since those tabs are no longer in the sheets.
const BUILTIN_MONTH_SHEETS = {
  '2026-12': '',
  '2026-11': '',
  '2026-10': '', '2026-09': '', '2026-08': '', '2026-07': '', '2026-06': '',
};
/** The sales sheet link of a month ("2026-11"): the one typed in the app, else the built-in one, else ''. */
function monthSheetLink(key) { return String(S.monthSheets?.[key] || BUILTIN_MONTH_SHEETS[key] || ''); }
/** Every month with a sheet, as "2026-12:ID,2026-11:ID,…" for the Bales and RTS reads (this month: the sheet in Settings when it has no link). */
function salesMonthsParam() {
  const ids = {};
  for (const key of new Set([...Object.keys(BUILTIN_MONTH_SHEETS), ...Object.keys(S.monthSheets || {})])) {
    const id = monthSheetLink(key).match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1];
    if (id) ids[key] = id;
  }
  const now = monthKey(liveDayStart());
  if (!ids[now] && sheetId()) ids[now] = sheetId();
  return Object.entries(ids).map(([k, id]) => `${k}:${id}`).join(',');
}
/* Month view: any of the last 12 months can be picked, each with its own sales sheet link if it is in another file. */
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
/** First day of the month shown in the dashboard (this live day's month unless another one is picked). */
function dashMonthStart() {
  const live = liveDayStart();
  const m = String(DASH.month || '').match(/^(\d{4})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : new Date(live.getFullYear(), live.getMonth(), 1);
}
const dashPastMonth = () => monthKey(dashMonthStart()) !== monthKey(liveDayStart());
const dashMonthName = () => dashMonthStart().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
/** The sheet read for the month view: the link saved for that month, or else the sheet in Settings. */
function dashSheetId() {
  if (DASH.view !== 'month') return sheetId();
  const link = monthSheetLink(monthKey(dashMonthStart()));
  return link ? link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || '' : sheetId();
}
/** The daily tabs of a month, from day 01 to its end, or to today for the running month (such as 0111 … 1811). */
function monthTabs(start = liveDayStart()) {
  const live = liveDayStart();
  const running = start.getFullYear() === live.getFullYear() && start.getMonth() === live.getMonth();
  const days = running ? live.getDate() : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const mm = String(start.getMonth() + 1).padStart(2, '0');
  return Array.from({ length: days }, (_, i) => `${String(i + 1).padStart(2, '0')}${mm}`);
}
/** Only the tabs the sheet really has: Google answers a missing tab with another tab. All of them when the list is unreadable. */
async function existingMonthTabs(id, start = dashMonthStart()) {
  const wanted = monthTabs(start);
  try {
    const names = ((await (await fetch(`/api/sheet/tabs?id=${encodeURIComponent(id)}`)).json()).tabs || []).map((t) => t.name.trim());
    return names.length ? wanted.filter((t) => names.includes(t)) : wanted;
  } catch {
    return wanted;
  }
}
/** Rows of the shown month only, so a leftover row of another month in the Summary tab is not counted. */
function rowsOfMonth(rows, start = dashMonthStart()) {
  const dayKey = (d) => `${d.getMonth()}-${d.getDate()}`;
  const dated = rows.map((r) => ({ r, d: expenseDate(r.date) }));
  const inMonth = dated.filter(({ r, d }) => (d
    ? d.getMonth() === start.getMonth() && (!/\d{4}/.test(r.date) || d.getFullYear() === start.getFullYear())
    : Boolean(r.tab)));
  // A day read from its daily tab is not counted again from the Summary tab.
  const fromTabs = new Set(inMonth.filter(({ r, d }) => r.tab && d).map(({ d }) => dayKey(d)));
  return inMonth.filter(({ r, d }) => r.tab || !fromTabs.has(dayKey(d))).map(({ r }) => r);
}
function renderMonthPick() {
  $('dashMonthWrap').hidden = DASH.view !== 'month';
  if (DASH.view !== 'month') return;
  const live = liveDayStart();
  $('dashMonth').replaceChildren(...Array.from({ length: 12 }, (_, i) => {
    const d = new Date(live.getFullYear(), live.getMonth() - i, 1);
    return el('option', { value: monthKey(d), text: `${d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}${i ? '' : ' (this month)'}` });
  }));
  $('dashMonth').value = monthKey(dashMonthStart());
  $('dashMonthSheet').value = monthSheetLink($('dashMonth').value);
}
function dashTabs() {
  const today = liveDayStart();
  return Array.from({ length: 14 }, (_, i) => liveTabFor(new Date(today.getTime() - i * 86400000 + 3600000)));
}
/* Expenses: the EXPENSES tab of the LIVE SELLING SALES workbook (the link in Bales -> Bale list).
   Only rows with a DATE count: this month's in the month view, the live day's in the day view. */
const MONTHS3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** "Nov 18, 2026", "Sept 9, 2026" or "November 18" as a date; null when there is no date. */
function expenseDate(text) {
  const m = String(text || '').trim().match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s*(\d{4})?/);
  if (m) {
    const mi = MONTHS3.indexOf(m[1].slice(0, 3).toUpperCase());
    // Without a year, a month later than this one means last year's.
    const now = liveDayStart();
    if (mi >= 0) return new Date(Number(m[3]) || now.getFullYear() - (mi > now.getMonth() ? 1 : 0), mi, Number(m[2]));
  }
  const t = Date.parse(text);
  return text && Number.isFinite(t) ? new Date(t) : null;
}
async function loadExpenses() {
  const id = String(S.baleCfg?.workbook || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
  if (!id) { DASH.exp = { rows: [], error: 'no-link' }; return; }
  try {
    const response = await fetch(`/api/sheet/expenses?id=${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the EXPENSES tab.');
    DASH.exp = { rows: (data.rows || []).map((r) => ({ ...r, d: expenseDate(r.date) })), error: '' };
  } catch (err) {
    DASH.exp = { rows: [], error: oldServerHint(err) };
  }
}
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/* Live seller fee: the GCASH tab of the same workbook. Dated rows count, like the expenses. */
async function loadLiveFee() {
  const id = String(S.baleCfg?.workbook || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
  if (!id) { DASH.fee = { rows: [], error: 'no-link' }; return; }
  try {
    const response = await fetch(`/api/sheet/livefee?id=${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the GCASH tab.');
    DASH.fee = { rows: (data.rows || []).map((r) => ({ ...r, d: expenseDate(r.date) })), error: '' };
    // ADMIN FEE from the GCASH tab (null when the tab has no such column, or the laptop app is older).
    DASH.fee.admin = Array.isArray(data.admin) ? data.admin.map((r) => ({ ...r, d: expenseDate(r.date) })) : null;
  } catch (err) {
    DASH.fee = { rows: [], error: oldServerHint(err) };
  }
}
/* TEMPORARY: amounts from the TikTok Seller Center income report (Nov 1–29, 2026). Each list is used only while the
   sheet gives no amounts of that kind (old server, or the column not filled in yet). [live date, order ID, pesos] */
var TEMP_RTS_FEES = [
  ['October 25, 2026', '586787151104411251', 111.97],
  ['October 25, 2026', '586787059573163635', 105.85],
  ['November 8, 2026', '587068268710429793', 77.93],
];
var TEMP_SHIPPING_FEES = [
  ['November 12, 2026', '587147986305451717', 13],
  ['November 14, 2026', '587196420743530148', 33],
  ['November 16, 2026', '587230267684128535', 59],
  ['November 16, 2026', '587223640960108344', 38],
  ['November 17, 2026', '587237881849546414', 45.94], // Not found in the sheet, so its whole negative settlement.
  ['November 18, 2026', '587272218526386173', 92],
  ['November 18, 2026', '587252691690161743', 35],
  ['November 18, 2026', '587252318326195753', 22],
];
function fillTempFees() {
  const make = (list) => list.map(([date, order, amount]) => ({ date, order, amount, d: expenseDate(date) }));
  // What the sheet gave (or the temporary amounts), kept so an uploaded TikTok report can be laid over it again.
  if (!DASH.rts.base) {
    DASH.rts.base = {
      charges: DASH.rts.charges?.length ? DASH.rts.charges : make(TEMP_RTS_FEES), tempFee: !DASH.rts.charges?.length,
      shipping: DASH.rts.shipping?.length ? DASH.rts.shipping : make(TEMP_SHIPPING_FEES), tempShip: !DASH.rts.shipping?.length,
    };
  }
  const base = DASH.rts.base;
  // The uploaded TikTok income report wins for every order it has; the rest still come from the sheet.
  const report = typeof incomeLists === 'function' ? incomeLists() : { has: false, tax: [] };
  DASH.tax = report.tax || [];
  if (report.has) {
    const notIn = (l) => l.filter((x) => !x.order || !report.orders.has(String(x.order).trim()));
    DASH.rts.charges = [...report.charges, ...notIn(base.charges)];
    DASH.rts.shipping = [...report.shipping, ...notIn(base.shipping)];
    DASH.rts.tempFee = false;
    DASH.rts.tempShip = false;
    DASH.rts.fromReport = report.label;
    return;
  }
  DASH.rts.charges = base.charges;
  DASH.rts.shipping = base.shipping;
  DASH.rts.tempFee = base.tempFee;
  DASH.rts.tempShip = base.tempShip;
  DASH.rts.fromReport = '';
}
/* RTS: returned orders and their TikTok charges, from the LIVE SELLING SALES workbook. */
async function loadRts() {
  const id = String(S.baleCfg?.workbook || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
  if (!id) { DASH.rts = { orders: [], charges: [], error: 'no-link' }; fillTempFees(); return; }
  try {
    const response = await fetch(`/api/sheet/rts?id=${encodeURIComponent(id)}&months=${encodeURIComponent(salesMonthsParam())}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the RTS data.');
    const dated = (l) => (l || []).map((r) => ({ ...r, d: expenseDate(r.date) }));
    DASH.rts = { orders: dated(data.orders), charges: dated(data.charges), shipping: dated(data.shipping), hasShipping: data.hasShipping, error: '' };
  } catch (err) {
    DASH.rts = { orders: [], charges: [], error: oldServerHint(err) };
  }
  fillTempFees();
}
/** Status of a dashboard row: an order returned in full in the workbook is RTS, even if the daily tab still says YES. */
function dashRowStatus(r) {
  const status = dashStatus(r);
  if (!['paid', 'waiting', 'unpaid'].includes(status)) return status;
  const order = String(r.order || '').trim();
  return order && (DASH.rts?.orders || []).some((o) => o.full && o.order === order) ? 'rts' : status;
}
/** Expenses for the dashboard view: dated this month (month view) or on the live day of the tab (day view). */
function dashExpenses() { return dashDated(DASH.exp?.rows || []); }
/** Dated rows that belong to the dashboard view, with their total. */
function dashDated(rows) {
  const live = liveDayStart();
  const start = dashMonthStart();
  let list;
  if (DASH.view === 'month') list = rows.filter((r) => r.d && r.d.getFullYear() === start.getFullYear() && r.d.getMonth() === start.getMonth());
  else {
    const tab = DASH.tab || '';
    const day = /^\d{4}$/.test(tab) ? new Date(live.getFullYear() - (Number(tab.slice(2)) > live.getMonth() + 1 ? 1 : 0), Number(tab.slice(2)) - 1, Number(tab.slice(0, 2))) : null;
    list = day ? rows.filter((r) => r.d && sameDay(r.d, day)) : [];
  }
  return { list, total: list.reduce((s, r) => s + r.amount, 0), undated: rows.filter((r) => !r.d).reduce((s, r) => s + r.amount, 0), undatedCount: rows.filter((r) => !r.d).length };
}
async function loadDash() {
  // A slower, older read must not replace the month or tab picked after it.
  const turn = (DASH.turn = (DASH.turn || 0) + 1);
  const id = dashSheetId();
  if (!id) {
    DASH.rows = [];
    DASH.loading = false;
    DASH.error = DASH.view === 'month' && monthSheetLink(monthKey(dashMonthStart())) ? 'The sheet link for this month is not a Google Sheets link.' : 'Add the Google Sheet link in Settings → Google Sheet first.';
    renderDash();
    return;
  }
  DASH.loading = true;
  renderDash();
  const expJob = Promise.all([loadExpenses(), loadLiveFee(), loadRts()]);
  try {
    if (DASH.view === 'month') {
      // Month view: every daily tab of the month (the source of truth), so a new live and its DP count at once.
      const tabs = await existingMonthTabs(id);
      const response = await fetch(`/api/sheet/month?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(tabs.join(','))}&month=${monthKey(dashMonthStart())}`);
      const data = await response.json();
      if (turn !== DASH.turn) return;
      if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
      const month = oneCopyPerDay(data.found ? data.rows : []);
      DASH.rows = rowsOfMonth(month.rows);
      const kept = new Set(DASH.rows.map((r) => r.date));
      DASH.capRows = null;
      DASH.capSource = data.found && data.hasCapital ? (data.tabsRead ? 'daily tabs' : 'Summary tab') : '';
      DASH.monthTabs = data.tabsRead || null;
      DASH.monthFailed = data.failed || [];
      DASH.monthSummaryDays = (data.summaryDays || []).filter((d) => !month.fixed.includes(d) && kept.has(d));
      DASH.tab = 'month';
      DASH.error = DASH.rows.length ? ''
        : `No ${dashMonthName()} sales found in this sheet. If they are in another file, paste its link in “Sheet link for this month”.${DASH.monthFailed.length ? ` Could not read ${DASH.monthFailed.join(', ')}.` : ''}`;
      DASH.at = Date.now();
      await expJob;
      if (turn !== DASH.turn) return;
      DASH.loading = false;
      renderDash();
      return;
    }
    const tab = $('dashTab').value;
    const response = await fetch(`/api/sheet/day?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
    const data = await response.json();
    if (turn !== DASH.turn) return;
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    DASH.rows = data.found ? data.rows : [];
    DASH.capRows = data.capitalRows || null;
    DASH.capSource = data.found ? data.capitalSource || '' : '';
    DASH.tab = tab;
    DASH.error = data.found ? '' : `There is no tab ${tab} in the sheet yet.`;
    DASH.at = Date.now();
  } catch (err) {
    if (turn !== DASH.turn) return;
    DASH.error = oldServerHint(err);
    // Another month's numbers must not stay under this month's name.
    if (DASH.view === 'month') DASH.rows = [];
  }
  await expJob;
  if (turn !== DASH.turn) return;
  DASH.loading = false;
  renderDash();
}
/** A daily tab with no DATE header arrives undated (its date is the tab name), and the server then adds the same day
    again from the Summary tab. Give those rows their date and drop the second copy. */
function oneCopyPerDay(rows) {
  const dateOf = new Map();
  for (const r of rows) {
    if (!r.tab || r.date !== r.tab) continue;
    const month = new Date(2000, Number(r.tab.slice(2)) - 1, 1).toLocaleDateString('en-US', { month: 'long' });
    dateOf.set(r.tab, `${month} ${Number(r.tab.slice(0, 2))}`);
  }
  const fixed = [...dateOf.values()];
  const kept = rows.filter((r) => r.tab || !fixed.includes(r.date)).map((r) => (r.tab && r.date === r.tab ? { ...r, date: dateOf.get(r.tab) } : r));
  return { rows: kept, fixed };
}
function sumBy(list, key) { return list.reduce((s, r) => s + (Number(r[key]) || 0), 0); }
function groupBuyers(list) {
  const map = new Map();
  for (const r of list) {
    const key = handleKey(r.username || r.name);
    if (!map.has(key)) map.set(key, { username: r.username, name: r.name, items: 0, amount: 0 });
    const b = map.get(key);
    b.items += r.items;
    b.amount += r.total || r.amount;
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount);
}
/** A paid row with no order number yet (ORDER ID empty or PF, DONE CO empty or NO): same rule as "Paid, Not CO". */
function dashNotCheckedOut(r) {
  const done = String(r.done || '').trim();
  return /^(PF)?$/i.test(String(r.order || '').trim()) && (!done || /^NO/i.test(done));
}
/** The dashboard's list for them, above the unpaid list (made here, so the page file stays as it is). */
function paidNoCoList() {
  if (!$('dashPaidNoCo')) {
    $('dashUnpaid').parentElement.prepend(el('h3', { id: 'dashPaidNoCoTitle' }), el('ul', { class: 'dashed dashList', id: 'dashPaidNoCo' }));
  }
}
function renderDash() {
  if (!$('dashModal') || $('dashModal').hidden) return;
  $('dashStatus').textContent = DASH.loading ? 'Reading the sheet…'
    : DASH.error ? DASH.error
      : `${DASH.view === 'month' ? (DASH.monthTabs ? `${dashMonthName()} (${plural(DASH.monthTabs.length, 'daily tab')}: ${DASH.monthTabs.join(', ')}${DASH.monthSummaryDays?.length ? ` + Summary tab for ${DASH.monthSummaryDays.join(', ')}` : ''})${DASH.monthFailed?.length ? ` · could not read ${DASH.monthFailed.join(', ')}, refresh` : ''}` : `${dashMonthName()} (Summary tab)`) : `Tab ${DASH.tab}`} · updated ${new Date(DASH.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · refreshes every minute`;
  const rows = DASH.rows.map((r) => ({ ...r, status: dashRowStatus(r) }));
  const of = (s) => rows.filter((r) => r.status === s);
  const paid = of('paid'), waiting = of('waiting'), unpaid = of('unpaid'), jj = of('jj'), free = of('free'), personal = of('personal');
  const cancelled = of('cancelled'), rts = of('rts');
  const live = rows.filter((r) => !['personal', 'cancelled', 'rts'].includes(r.status));
  const sales = [...paid, ...waiting, ...unpaid];
  const items = (l) => sumBy(l, 'items');
  const personalDue = personal.filter((r) => personalToPay(r) && r.amount > 0);
  const personalOwed = sumBy(personalDue, 'total') - Math.min(sumBy(personalDue, 'total'), sumBy(personalDue, 'dp'));
  const buyers = new Set(live.map((r) => handleKey(r.username || r.name))).size;
  const collected = sumBy(paid, 'total');
  // DP already received on items not fully paid yet (DP column of unpaid / waiting rows). It is money in hand,
  // so it shows as collected and comes off what is still owed. NET INCOME stays on fully paid items.
  const dpOf = (l) => Math.min(sumBy(l, 'total'), sumBy(l, 'dp'));
  const dpUnpaid = dpOf(unpaid), dpWaiting = dpOf(waiting), dpIn = dpUnpaid + dpWaiting;
  /** Buyers with what they still owe after their DP, largest first. */
  const owedBy = (l) => {
    const dp = new Map();
    for (const r of l) { const k = handleKey(r.username || r.name); dp.set(k, (dp.get(k) || 0) + (Number(r.dp) || 0)); }
    return groupBuyers(l).map((b) => ({ ...b, amount: Math.max(0, b.amount - (dp.get(handleKey(b.username || b.name)) || 0)) })).sort((a, b) => b.amount - a.amount);
  };
  const expected = collected + sumBy(waiting, 'total') + sumBy(unpaid, 'total');
  const tile = (label, value, sub, cls = '', style) => el('div', { class: `dashTile ${cls}`, style }, el('span', { class: 'dashLabel', text: label }), el('b', { text: value }), sub ? el('span', { class: 'dashSub', text: sub }) : null);
  // Net income = collected - capital of the paid items - capital of free items - admin fee - live seller fee - expenses.
  const capList = DASH.capSource === 'daily tab' || DASH.view === 'month' ? rows : (DASH.capRows || []).map((r) => ({ ...r, status: dashRowStatus(r) }));
  const hasCap = Boolean(DASH.capSource);
  const capOf = (...st) => capList.filter((r) => st.includes(r.status)).reduce((s, r) => s + (Number(r.capital) || 0), 0);
  const capPaid = capOf('paid'), capFree = capOf('free'), capOpen = capOf('waiting', 'unpaid');
  // Expenses (EXPENSES tab of the LIVE SELLING SALES workbook) also come off the net income.
  const exp = dashExpenses();
  const fee = dashDated(DASH.fee?.rows || []);
  // Admin fee and live seller fee are the same for every live day: fill the days where ADMIN FEE was not typed.
  const feeRows = [...live, ...rts]; // The day's fee stays even if its row was returned.
  const dayKey = (d) => (d ? `${d.getMonth()}-${d.getDate()}` : '');
  const typedDays = new Set(feeRows.filter((r) => r.adminFee).map((r) => dayKey(expenseDate(r.date))));
  // ADMIN FEE comes from the GCASH tab, like the live seller fee. Without that column: the ADMIN FEE typed in the
  // daily tabs, and the live seller fee's amount for the days where none was typed.
  const adminGcash = DASH.fee?.admin ? dashDated(DASH.fee.admin) : null;
  const adminMissing = adminGcash ? [] : DASH.view === 'month' ? fee.list.filter((f) => !typedDays.has(dayKey(f.d))) : sumBy(feeRows, 'adminFee') ? [] : fee.list;
  const adminFee = adminGcash ? adminGcash.total : sumBy(feeRows, 'adminFee') + sumBy(adminMissing, 'amount');
  // Returns: only TikTok's charge is a loss (the returned sales are already left out).
  const rtsFee = dashDated(DASH.rts?.charges || []);
  const back = dashDated(DASH.rts?.orders || []).list;
  // Without the workbook's returns (old server), count the RTS rows of the daily tabs.
  const returned = DASH.rts?.error ? rts : back;
  const backBuyers = [...new Set(returned.map((o) => handleKey(o.username || o.name)))];
  const backOrders = DASH.rts?.error ? new Set(rts.map((r) => r.order && !/RTS/i.test(r.order) ? r.order : handleKey(r.username || r.name))).size : back.length;
  const ship = dashDated(DASH.rts?.shipping || []);
  // Withholding tax and other adjustments from the uploaded TikTok income report.
  const tax = dashDated(DASH.tax || []);
  const net = collected - capPaid - capFree - adminFee - fee.total - exp.total - rtsFee.total - ship.total - tax.total;
  const netAll = expected - capPaid - capOpen - capFree - adminFee - fee.total - exp.total - rtsFee.total - ship.total - tax.total;
  const monthWord = dashPastMonth() ? `in ${dashMonthName()}` : 'this month';
  const rtsWhen = DASH.view === 'month' ? monthWord : 'this live day';
  const stale = DASH.rts?.error && DASH.rts.error !== 'no-link' ? ' · the app server is still old, so the sheet is not read' : '';
  const tempNote = ` · TEMPORARY amount from the TikTok report (Nov 1–29)${stale}`;
  const reportNote = DASH.rts?.fromReport ? ` · from the ${DASH.rts.fromReport}` : '';
  // TikTok fees are listed with the deductions, so the sales cards show the money before them (taken off only once).
  const tiktok = sumBy(paid.filter((r) => /\bCOD\b/.test(r.mop)), 'deduction');
  const netStyle = 'background:rgba(16,185,129,.12);border:2px solid rgba(52,211,153,.7)';
  // DEDUCTION and EARNING by payment type: COD goes through TikTok, any other MOP was paid direct (PF).
  const codPaid = paid.filter((r) => /\bCOD\b/.test(r.mop));
  const pfPaid = paid.filter((r) => r.mop && !/\bCOD\b/.test(r.mop));
  const pfOff = sumBy(pfPaid, 'deduction'), pfEarn = sumBy(pfPaid, 'earning'), codEarn = sumBy(codPaid, 'earning');
  const noMopDed = sumBy(paid.filter((r) => !r.mop), 'deduction');
  // Cards that belong together share a titled group of one or more rows.
  const section = (title, ...rows) => el('div', { style: 'grid-column:1/-1;width:100%;min-width:0;display:flex;flex-direction:column;gap:6px' },
    el('span', { style: 'font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;opacity:.75', text: title }),
    ...rows.map((tiles) => el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(136px,1fr));gap:10px' }, ...tiles)));
  const deductions = capPaid + capFree + tiktok + adminFee + fee.total + exp.total + rtsFee.total + ship.total + tax.total;
  $('dashTiles').replaceChildren(
    section('Money', [
      tile('Paid sales', pesoX(collected + dpIn + tiktok), `${plural(items(paid), 'item')} paid${dpIn ? ` + DP ${pesoX(dpIn)}` : ''}${tiktok ? ` · before TikTok fees · received: ${pesoX(collected + dpIn)}` : ''}`, 'good big'),
      tile('Unpaid (not checked out)', pesoX(sumBy(unpaid, 'total') - dpUnpaid), `${plural(items(unpaid), 'item')} · ${plural(groupBuyers(unpaid).length, 'buyer')}${dpUnpaid ? ` · DP ${pesoX(dpUnpaid)} taken off` : ''}${personalDue.length ? ` · plus PERSONAL unpaid: ${pesoX(personalOwed)} (${plural(items(personalDue), 'item')})` : ''}${waiting.length ? ` · plus checked out, PAID empty: ${pesoX(sumBy(waiting, 'total') - dpWaiting)} (${plural(items(waiting), 'item')})` : ''}`, 'warn'),
      tile('If everyone pays', pesoX(expected + tiktok), 'paid sales + unpaid', 'big'),
      hasCap
        ? tile('NET INCOME (paid)', pesoX(net), `Paid sales${dpIn ? ' (without DP)' : ''} − deductions · if everyone pays: ${pesoX(netAll)}`, net < 0 ? 'bad big' : 'good big', net < 0 ? 'background:rgba(244,63,94,.12);border:2px solid rgba(251,113,133,.7)' : netStyle)
        : tile('NET INCOME (paid)', '—', 'No CAPITAL found: add a Summary tab with a CAPITAL column', 'big', netStyle)]),
    section(`Deductions from the net income${hasCap ? ` · total ${pesoX(deductions)}` : ''}`, [
      tile('Capital', hasCap ? pesoX(capPaid + capFree) : '—', hasCap ? `${pesoX(capPaid)} paid items + ${pesoX(capFree)} free items (from ${DASH.capSource})` : 'capital unknown: add a CAPITAL column'),
      tile('TikTok fees (COD)', pesoX(sumBy(codPaid, 'deduction')), `DEDUCTION of ${plural(items(codPaid), 'paid COD item')}${noMopDed ? ` · MOP empty, not counted: ${pesoX(noMopDed)}` : ''}`),
      tile('Admin fee', pesoX(adminFee), adminGcash ? `ADMIN FEE in the GCASH tab, dated ${DASH.view === 'month' ? monthWord : 'this live day'}` : `ADMIN FEE column${DASH.view === 'month' ? ', all live days' : ''}${adminMissing.length ? ` · includes ${pesoX(sumBy(adminMissing, 'amount'))} not typed for ${adminMissing.map((f) => f.date).join(', ')} (same as the live seller fee)` : ''}`, 'info'),
      tile('Live seller fee', DASH.fee?.error ? '—' : pesoX(fee.total), DASH.fee?.error === 'no-link' ? 'Add your LIVE SELLING SALES link in Bales → Bale list to take off the live seller fee'
        : DASH.fee?.error ? `Not taken off. GCASH tab not read: ${DASH.fee.error}`
          : `LIVE SELLER FEE in the GCASH tab, dated ${DASH.view === 'month' ? monthWord : 'this live day'}`, 'info')], [
      tile('Expenses', DASH.exp?.error ? '—' : pesoX(exp.total), DASH.exp?.error === 'no-link' ? 'Add your LIVE SELLING SALES link in Bales → Bale list to take off the EXPENSES tab'
        : DASH.exp?.error ? `EXPENSES tab not read: ${DASH.exp.error}`
          : `${plural(exp.list.length, 'item')} dated ${DASH.view === 'month' ? monthWord : 'this live day'} in the EXPENSES tab${exp.undatedCount ? ` · ${plural(exp.undatedCount, 'row')} with no DATE (${pesoX(exp.undated)}) not counted` : ''}`, 'info'),
      tile('RTS fee (loss)', pesoX(rtsFee.total), `${plural(backBuyers.length, 'buyer')} did RTS ${rtsWhen} (${plural(backOrders, 'order')}) · TikTok charge on ${plural(rtsFee.list.length, 'order')}${DASH.rts?.tempFee ? tempNote : reportNote}`, 'bad'),
      tile('Extra shipping fee', pesoX(ship.total), `${plural(ship.list.length, 'charge')} dated ${rtsWhen}${DASH.rts?.tempShip ? tempNote : reportNote || ' in the OVERALL tab'}`, 'bad'),
      tile('Tax & adjustments', pesoX(tax.total), DASH.tax?.length ? `${plural(tax.list.length, 'item')} dated ${rtsWhen} (withholding tax…)${reportNote}` : 'Upload the TikTok income report (Dashboard → TikTok report)', 'bad')]),
    section('Sales', [
      tile('Items mined', String(items(live)), plural(buyers, 'buyer')),
      tile('Gross sales', pesoX(sumBy(sales, 'amount')), 'AMOUNT, without JJ and free'),
      tile('JJ (lost)', pesoX(sumBy(jj, 'amount')), `${plural(items(jj), 'item')} · ${plural(groupBuyers(jj).length, 'buyer')}${cancelled.length || rts.length ? ` · not counted: ${cancelled.length} cancelled, ${rts.length} RTS` : ''}`, 'bad')]),
    section('PF · already counted in Paid sales', [
      tile('PF discount', pesoX(pfOff), `${plural(items(pfPaid.filter((r) => r.deduction)), 'item')} with a discount · paid direct (not COD)`),
      tile('PF additional earnings', `+${pesoX(pfEarn)}`, `EARNING of ${plural(items(pfPaid.filter((r) => r.earning)), 'item')} paid direct · less PF discount: ${pesoX(pfEarn - pfOff)}${codEarn ? ` · COD earnings, not included: ${pesoX(codEarn)}` : ''}`, 'good')]),
  );
  fitDashTiles();
  // Progress bar: share of the expected money by status.
  const parts = [['Paid', collected + dpIn, 'good'], ['Waiting', sumBy(waiting, 'total') - dpWaiting, 'info'], ['Unpaid', sumBy(unpaid, 'total') - dpUnpaid, 'warn'], ['JJ', sumBy(jj, 'amount'), 'bad']];
  const whole = parts.reduce((s, p) => s + p[1], 0) || 1;
  $('dashBar').replaceChildren(...parts.filter((p) => p[1] > 0).map(([label, v, cls]) => el('span', { class: `seg ${cls}`, style: `width:${(v / whole) * 100}%`, title: `${label}: ${pesoX(v)}` })));
  $('dashLegend').replaceChildren(...parts.map(([label, v, cls]) => el('span', { class: 'row' }, el('i', { class: `dot ${cls}` }), `${label} ${pesoX(v)} (${Math.round((v / whole) * 100)}%)`)));
  // Payment method of the paid money.
  const mops = new Map();
  for (const r of paid) { const m = r.mop || 'OTHER'; mops.set(m, (mops.get(m) || 0) + r.total); }
  if (dpIn) mops.set('DP', dpIn);
  $('dashMop').replaceChildren(...([...mops.entries()].sort((a, b) => b[1] - a[1]).map(([m, v]) => el('span', { class: 'tag', text: `${m} ${pesoX(v)}` }))), ...(mops.size ? [] : [el('span', { class: 'dim tiny', text: 'No paid rows yet.' })]));
  const list = (id, l, empty, withInvoice) => $(id).replaceChildren(...(l.length ? l.map((b) => el('li', { class: 'row between' },
    el('span', {}, el('b', { text: `@${b.username || b.name}` }), el('span', { class: 'dim tiny', text: ` ${b.name && b.name !== b.username ? b.name + ' · ' : ''}${plural(b.items, 'item')}` })),
    el('span', { class: 'row' }, el('b', { class: 'amberText', text: pesoX(b.amount) }),
      withInvoice ? el('button', { class: 'chipBtn', onclick: () => { $('dashModal').hidden = true; openInvoice(b.username, DASH.view === 'month' ? monthKey(dashMonthStart()) : undefined); } }, icon('receipt'), 'Invoice') : null)))
    : [el('li', { class: 'dim tiny', text: empty })]));
  const noCo = paid.filter(dashNotCheckedOut);
  paidNoCoList();
  $('dashPaidNoCoTitle').textContent = `PAID: NOT CHECKED OUT YET${noCo.length ? ` · ${plural(items(noCo), 'item')} · ${pesoX(sumBy(noCo, 'total'))}` : ''}`;
  list('dashPaidNoCo', groupBuyers(noCo), 'No paid items waiting for checkout.', false);
  list('dashUnpaid', owedBy([...unpaid, ...personalDue]), 'No unpaid items. 🎉', true);
  list('dashWaiting', owedBy(waiting), 'Nobody is waiting for payment.', false);
  list('dashJj', groupBuyers(jj).map((b) => ({ ...b, amount: b.amount })), 'No JJ in this tab.', false);
  renderDashDays(rows);
  // This app's printed stickers for the same live day, to spot rows missing from the sheet.
  if (DASH.view === 'month') { $('dashCheck').textContent = `${plural(new Set(rows.map((r) => r.date)).size, 'live day')} ${monthWord}${personal.length ? ` · personal sales: ${personal.length}, ${pesoX(sumBy(personal, 'total'))}` : ''}`; drawIcons(); return; }
  const printed = invoiceRecords('all').filter((r) => liveTabFor(new Date(ledgerTime(r))) === DASH.tab);
  $('dashCheck').textContent = DASH.tab ? `Printed in this app for tab ${DASH.tab}: ${plural(printed.reduce((s, r) => s + (r.quantity || 1), 0), 'sticker')} · rows in the sheet from the live: ${live.length}${free.length ? ` (incl. ${free.length} free)` : ''}${personal.length ? ` · personal sales: ${personal.length}, ${pesoX(sumBy(personal, 'total'))}` : ''}` : '';
  drawIcons();
}
/** A long amount gets a smaller font, so it stays inside its box. */
function fitDashTiles() {
  for (const value of $('dashTiles').querySelectorAll('.dashTile > b')) {
    value.style.fontSize = '';
    value.style.whiteSpace = 'nowrap';
    const box = getComputedStyle(value.parentElement);
    const room = value.parentElement.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
    const text = document.createRange();
    text.selectNodeContents(value);
    const width = text.getBoundingClientRect().width;
    if (room > 0 && width > room) value.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(value).fontSize) * (room / width) * 0.97 * 10) / 10}px`;
  }
}
window.addEventListener('resize', () => { if ($('dashModal') && !$('dashModal').hidden) fitDashTiles(); });
/** Month view: one row per live day (items, collected, unpaid, JJ, net income), with a bar for the net. */
function renderDashDays(rows) {
  const box = $('dashDays');
  box.hidden = DASH.view !== 'month';
  if (box.hidden) return;
  const days = new Map();
  for (const r of rows) {
    if (['personal', 'cancelled'].includes(r.status)) continue; // RTS rows stay for their admin fee.
    if (!days.has(r.date)) days.set(r.date, []);
    days.get(r.date).push(r);
  }
  const dayNo = (d) => Number(String(d).match(/\b(\d{1,2})\b/)?.[1]) || 0;
  const shown = new Set([...days.keys()].map(dayNo));
  const month = dashMonthStart().toLocaleDateString('en-US', { month: 'long' });
  for (const f of [DASH.fee?.rows, DASH.fee?.admin, DASH.rts?.charges, DASH.rts?.shipping, DASH.tax].flatMap((l) => dashDated(l || []).list)) {
    if (!shown.has(f.d.getDate())) { days.set(`${month} ${f.d.getDate()}`, []); shown.add(f.d.getDate()); }
  }
  const cap = (l, ...st) => l.filter((r) => st.includes(r.status)).reduce((s, r) => s + (Number(r.capital) || 0), 0);
  const stats = [...days.entries()].sort((a, b) => dayNo(a[0]) - dayNo(b[0])).map(([date, l]) => {
    const of = (st) => l.filter((r) => r.status === st);
    const collected = sumBy(of('paid'), 'total');
    // Expenses dated on this live day come off its net income too.
    const day = expenseDate(date);
    const spent = day ? (DASH.exp?.rows || []).filter((r) => r.d && sameDay(r.d, day)).reduce((s, r) => s + r.amount, 0) : 0;
    const liveFee = day ? sumBy((DASH.fee?.rows || []).filter((r) => r.d && sameDay(r.d, day)), 'amount') : 0;
    const returnFee = day ? sumBy((DASH.rts?.charges || []).filter((r) => r.d && sameDay(r.d, day)), 'amount') : 0;
    const shipFee = day ? sumBy((DASH.rts?.shipping || []).filter((r) => r.d && sameDay(r.d, day)), 'amount') : 0;
    const taxFee = day ? sumBy((DASH.tax || []).filter((r) => r.d && sameDay(r.d, day)), 'amount') : 0;
    const admin = DASH.fee?.admin ? (day ? sumBy(DASH.fee.admin.filter((r) => r.d && sameDay(r.d, day)), 'amount') : 0) : sumBy(l, 'adminFee') || liveFee;
    const net = collected - cap(l, 'paid') - cap(l, 'free') - admin - liveFee - spent - returnFee - shipFee - taxFee;
    // DP on rows not paid yet: collected, and off the unpaid (net income stays on fully paid items).
    const open = [...of('unpaid'), ...of('waiting')];
    const dp = Math.min(sumBy(open, 'total'), sumBy(open, 'dp'));
    return { date, items: sumBy(l.filter((r) => r.status !== 'rts'), 'items'), collected: collected + dp, unpaid: sumBy(open, 'total') - dp, jj: sumBy(of('jj'), 'amount'), net };
  });
  const max = Math.max(1, ...stats.map((s) => Math.abs(s.net)));
  const hasCap = Boolean(DASH.capSource);
  $('dashDayRows').replaceChildren(...stats.map((s) => el('tr', {},
    el('td', { text: s.date }), el('td', { text: String(s.items) }), el('td', { class: 'okText', text: pesoX(s.collected) }),
    el('td', { class: 'amberText', text: pesoX(s.unpaid) }), el('td', { class: 'pinkText', text: pesoX(s.jj) }),
    el('td', { class: s.net < 0 ? 'pinkText' : 'okText', text: hasCap ? pesoX(s.net) : '—' }),
    el('td', {}, el('span', { class: `dayBar ${s.net < 0 ? 'neg' : ''}`, style: `width:${hasCap ? Math.round((Math.abs(s.net) / max) * 100) : 0}%` })))));
}
function setDashView(view) {
  DASH.view = view;
  for (const b of $$('[data-dashview]')) b.classList.toggle('active', b.dataset.dashview === view);
  $('dashTabWrap').hidden = view === 'month';
  $('dashTitle').textContent = view === 'month' ? 'Month Dashboard' : 'Live Dashboard';
  $('dashSub').textContent = view === 'month'
    ? 'Every live day of the chosen month, from the daily tabs of your Google Sheet (with CAPITAL for the net income and the DP column).'
    : 'Computed from the daily tab of your Google Sheet. Edit PAID, ORDER ID or MOP in the sheet and the dashboard follows.';
  DASH.rows = [];
  renderMonthPick();
  loadDash();
}
function openDash() {
  const pick = $('dashTab');
  const keep = pick.value;
  pick.replaceChildren(...dashTabs().map((t, i) => el('option', { value: t, text: i === 0 ? `${t} (this live day)` : t })));
  if (keep && [...pick.options].some((o) => o.value === keep)) pick.value = keep;
  $('dashModal').hidden = false;
  renderMonthPick();
  loadDash();
  clearInterval(DASH.timer);
  DASH.timer = setInterval(() => { if ($('dashModal').hidden) { clearInterval(DASH.timer); return; } loadDash(); }, 60000);
}
$('dashBtn').addEventListener('click', openDash);
for (const b of $$('[data-dashview]')) b.addEventListener('click', () => setDashView(b.dataset.dashview));
$('dashTab').addEventListener('change', loadDash);
$('dashRefresh').addEventListener('click', loadDash);

/* ---------- Live pin dashboard: everyone who mined, with their items and total ---------- */
// Reads the daily tab of the Google Sheet (the source of truth: duplicates you fixed there are fixed here),
// adds up every buyer's items and amount, and opens that buyer's invoice when the username is clicked.
var BUYERS = { tab: '', rows: [], loading: false, error: '', at: 0, turn: 0, timer: null };
function buyerList() {
  const map = new Map();
  for (const r of BUYERS.rows) {
    const key = handleKey(r.username || r.name);
    if (!key || dashStatus(r) === 'cancelled') continue;
    const b = map.get(key) || { key, username: String(r.username || r.name).replace(/^@+/, ''), name: '', items: 0, amount: 0, unpaid: 0, paid: 0, jj: 0, waiting: 0 };
    const qty = Math.max(1, Number(r.items) || 1);
    b.items += qty;
    const st = dashStatus(r);
    // For the box colour: paid (PAID = YES), JJ / RTS, checked out but PAID still empty.
    if (st === 'paid' || String(r.paid || '').trim().toUpperCase() === 'YES') b.paid += qty;
    else if (st === 'jj' || st === 'rts') b.jj += qty;
    else if (st === 'waiting') b.waiting += qty;
    if (st !== 'jj' && st !== 'rts') { const e = sheetInvoiceEntry(r); b.amount += e.qty * (e.price - (e.off || 0)); } // same as the invoice: after the PF discount
    const personalDue = typeof personalToPay === 'function' && personalToPay(r);
    if ((dashStatus(r) === 'unpaid' || personalDue) && !String(r.paid || '').trim()) b.unpaid += qty;
    if (r.name && !b.name) b.name = r.name;
    map.set(key, b);
  }
  return [...map.values()];
}
function renderBuyers() {
  const body = $('buyersBody');
  if (!body) return;
  const all = buyerList();
  const q = $('buyersSearch').value.trim().toLowerCase().replace(/^@+/, '');
  const sort = $('buyersSort').value;
  const list = all.filter((b) => !q || b.key.includes(q) || b.name.toLowerCase().includes(q));
  list.sort(sort === 'name' ? (a, b) => a.key.localeCompare(b.key)
    : sort === 'items' ? (a, b) => b.items - a.items || b.amount - a.amount
      : (a, b) => b.amount - a.amount || b.items - a.items);
  const totalItems = all.reduce((sum, b) => sum + b.items, 0);
  const totalAmount = all.reduce((sum, b) => sum + b.amount, 0);
  $('buyersCount').textContent = all.length;
  $('buyersTotal').textContent = peso(Math.round(totalAmount * 100) / 100);
  $('buyersItems').textContent = `(${plural(totalItems, 'item')})`;
  const clock = BUYERS.at ? new Date(BUYERS.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '';
  $('buyersStatus').textContent = BUYERS.loading && !BUYERS.at ? 'Reading the daily tab…'
    : BUYERS.error ? BUYERS.error
      : BUYERS.at ? `Tab ${BUYERS.tab} · ${plural(BUYERS.rows.length, 'row')} · read ${clock}${BUYERS.loading ? ' · reading again…' : ''}. Click a buyer's box to open the invoice.` : '';
  // Box colour: green = everything paid, amber = part paid, grey = JJ only; unpaid boxes stay as they are.
  const look = (b) => (b.jj && b.jj === b.items ? ['bcJj', 'JJ']
    : !b.unpaid && b.paid ? ['bcPaid', '✓ PAID']
      : b.unpaid && b.paid ? ['bcPart', `${b.unpaid} UNPAID`]
        : !b.unpaid && b.waiting ? ['bcWait', 'CHECKED OUT']
          : ['', b.unpaid ? `${b.unpaid} UNPAID` : '']);
  body.replaceChildren(...(list.length ? list.map((b) => { const [cls, badge] = look(b); return el('button', { class: `buyerCard ${cls}`, type: 'button', title: `Open the invoice for @${b.username}`, onclick: () => openQuickInvoice(b) },
    el('div', { class: 'bcTop' },
      el('span', { class: 'bcUser', text: `@${b.username}` }),
      badge ? el('span', { class: 'bcUnpaid', text: badge }) : null),
    el('div', { class: 'bcName', text: b.name && handleKey(b.name) !== b.key ? b.name : '' }),
    el('div', { class: 'bcStats' },
      el('div', { class: 'bcStat' }, el('b', { text: String(b.items) }), el('small', { text: b.items === 1 ? 'item mined' : 'items mined' })),
      el('div', { class: 'bcStat amt' }, el('b', { text: peso(Math.round(b.amount * 100) / 100) }), el('small', { text: 'total amount' }))),
    el('div', { class: 'bcHint', text: 'Click to open the invoice' }),
  ); }) : [el('div', { class: 'buyersEmpty', text: all.length ? 'No buyer matches your search.' : 'No mined items in this tab yet.' })]));
}
function fillBuyersTabs() {
  const pick = $('buyersTab');
  const tabs = dashTabs();
  const keep = pick.value;
  if (pick.dataset.key !== tabs.join(',')) {
    pick.dataset.key = tabs.join(',');
    pick.replaceChildren(...tabs.map((t, i) => el('option', { value: t, text: i === 0 ? `${t} (this live day)` : t })));
  }
  pick.value = keep && tabs.includes(keep) ? keep : tabs[0];
}
async function loadBuyers() {
  fillBuyersTabs();
  const id = sheetId();
  const tab = $('buyersTab').value;
  const turn = ++BUYERS.turn;
  if (!id) { Object.assign(BUYERS, { tab, rows: [], loading: false, error: 'Add the Google Sheet link in Settings → Live Connection first.', at: 0 }); renderBuyers(); return; }
  if (BUYERS.tab !== tab) Object.assign(BUYERS, { rows: [], at: 0 }); // another tab picked: do not show the old tab's buyers
  Object.assign(BUYERS, { tab, loading: true });
  renderBuyers();
  try {
    const response = await fetch(`/api/sheet/day?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
    const data = await response.json();
    if (turn !== BUYERS.turn) return;
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    Object.assign(BUYERS, { tab, rows: data.found ? data.rows : [], loading: false, error: data.found ? '' : `There is no tab ${tab} in the sheet yet.`, at: Date.now() });
  } catch (err) {
    if (turn !== BUYERS.turn) return;
    Object.assign(BUYERS, { loading: false, error: `${oldServerHint(err)} (showing the last list)` }); // the last good list stays on screen
  }
  renderBuyers();
}
/** After each print the sheet is written a moment later, so read it again shortly after. */
function scheduleBuyersReload() {
  if (typeof BUYERS === 'undefined' || !BUYERS || !$('buyersBody')) return;
  clearTimeout(BUYERS.timer);
  BUYERS.timer = setTimeout(() => loadBuyers(), 6000);
}
/** The invoice of one buyer, from the same daily tab the list was read from. */
function openBuyerInvoice(username) {
  const keepSource = S.invSource;
  S.invSource = 'sheet';
  openInvoice(username);
  S.invSource = keepSource;
  const tab = BUYERS.tab;
  const pick = $('invTab');
  if (tab && pick.value !== tab && [...pick.options].some((o) => o.value === tab)) {
    pick.value = tab;
    const sel = handleKey(username);
    INV_SHEET = { tab: '', rows: [], loading: true, error: '', at: 0 };
    renderInvoice(sel);
    loadInvoiceSheet(true).then(() => renderInvoice(sel));
  }
}
/* ---------- Quick invoice: one buyer, straight from their LIVE PIN DASHBOARD box ---------- */
// Everything the buyer mined in the dashboard's daily tab, what is already paid and what is left,
// ready to copy. No buyer list to pick from. "More options" opens the full invoice tool.
var QI = { key: '', username: '', name: '' };
function quickInvoice() {
  const key = QI.key;
  const rows = BUYERS.rows.filter((r) => handleKey(r.username || r.name) === key && dashStatus(r) !== 'cancelled');
  const billed = [], paid = [], due = [], free = [];
  let skipped = 0, dp = 0;
  for (const r of rows) {
    const st = dashStatus(r);
    if (st === 'jj' || st === 'rts') { skipped += Math.max(1, Number(r.items) || 1); continue; }
    if (st === 'free') { free.push(sheetInvoiceEntry(r)); continue; } // giveaway: shown, not billed, not paid
    const e = sheetInvoiceEntry(r);
    billed.push(e);
    const toPay = (st === 'unpaid' || (typeof personalToPay === 'function' && personalToPay(r))) && !String(r.paid || '').trim();
    (toPay ? due : paid).push(e);
    if (toPay && r.dp > 0) dp += r.dp;
  }
  const earlier = [];
  if ($('qiEarlier').checked && !UNPAID.error) {
    for (const row of UNPAID.rows) {
      if (row.tab === BUYERS.tab || handleKey(row.username) !== key) continue;
      earlier.push({ qty: row.items || 1, price: row.price, pf: false, off: 0, tab: row.tab, date: row.date });
      if (row.dp > 0) dp += row.dp;
    }
  }
  const sum = (list) => list.reduce((s, e) => s + e.qty * (e.price - (e.off || 0)), 0);
  const count = (list) => list.reduce((s, e) => s + e.qty, 0);
  const total = sum(billed), paidSum = sum(paid), earlierSum = sum(earlier);
  const owed = sum(due) + earlierSum;
  const dpOff = Math.min(owed, dp);
  const balance = owed - dpOff;
  const name = QI.name && handleKey(QI.name) !== key ? ` (${QI.name})` : '';
  // The date of this live, from the daily tab name (DDMM), such as "December 6".
  const liveDate = /^\d{4}$/.test(BUYERS.tab) ? new Date(2000, Number(BUYERS.tab.slice(2)) - 1, Number(BUYERS.tab.slice(0, 2))).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : BUYERS.tab;
  // Items mined: this live, plus the unpaid items of earlier lives when they are added.
  const todayItems = count(billed) + count(free) + skipped;
  const earlierItems = count(earlier);
  const allItems = todayItems + earlierItems;
  const out = [`@${QI.username}${name}`, earlierItems ? `Items mined: ${allItems} (${todayItems} on ${liveDate} + ${earlierItems} unpaid from earlier lives)` : `Items mined: ${todayItems}`, ''];
  if (billed.length) out.push(`${liveDate}:`, ...priceLines(billed).map((l) => `  ${l}`), `${earlier.length ? 'Subtotal' : 'TOTAL'}: ${peso(total)}`);
  else if (!free.length) out.push('No items in this live.');
  if (free.length) {
    // "FREE ITEM (P200)": the item's own price, not taken off and not counted as paid.
    const fg = new Map();
    for (const e of free) fg.set(e.price, (fg.get(e.price) || 0) + e.qty);
    for (const [price, qty] of [...fg].sort((a, b) => b[0] - a[0])) {
      const value = price > 0 ? ` (${peso(price)}${qty > 1 ? ' each' : ''})` : '';
      out.push(qty === 1 ? `FREE ITEM${value}` : `${qty} FREE ITEMS${value}`);
    }
  }
  if (paidSum > 0) out.push(`Paid: -${peso(paidSum)} (${itemsWord(count(paid))})`);
  if (skipped) out.push(`Not billed (JJ / RTS): ${itemsWord(skipped)}`);
  if (earlier.length) {
    out.push('', 'Unpaid from earlier lives:');
    const days = [...new Set(earlier.map((e) => e.tab))].sort((a, b) => (b.slice(2) + b.slice(0, 2)).localeCompare(a.slice(2) + a.slice(0, 2)));
    for (const tab of days) {
      const list = earlier.filter((e) => e.tab === tab);
      out.push(`${list[0].date || tab}:`, ...priceLines(list).map((l) => `  ${l}`));
    }
    out.push(`Subtotal: ${peso(earlierSum)}`);
  }
  if (dpOff > 0) out.push(`Less downpayment (DP): -${peso(dpOff)}`);
  out.push('', `BALANCE TO PAY: ${peso(balance)}`);
  if (balance <= 0 && billed.length) out.push('Fully paid. Thank you!');
  return { text: out.join('\n'), items: allItems, balance, paidSum };
}
function renderQuickInvoice() {
  const r = quickInvoice();
  $('qiText').value = r.text;
  $('qiStats').replaceChildren(
    el('div', { class: 'qiStat' }, el('b', { text: String(r.items) }), el('small', { text: r.items === 1 ? 'item mined' : 'items mined' })),
    el('div', { class: `qiStat ${r.balance > 0 ? 'due' : 'ok'}` }, el('b', { text: peso(r.balance) }), el('small', { text: 'to pay' })),
    el('div', { class: 'qiStat' }, el('b', { text: peso(r.paidSum) }), el('small', { text: 'paid' })));
  $('qiNote').textContent = $('qiEarlier').checked && UNPAID.loading ? 'Reading earlier lives…'
    : $('qiEarlier').checked && UNPAID.error ? `Earlier lives not added: ${UNPAID.error}`
      : `From daily tab ${BUYERS.tab}${BUYERS.at ? `, read ${new Date(BUYERS.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}. You can edit the text before copying.`;
}
function openQuickInvoice(b) {
  Object.assign(QI, { key: b.key, username: b.username, name: b.name || '' });
  $('qiTitle').textContent = `Invoice: @${b.username}`;
  $('qiSub').textContent = b.name && handleKey(b.name) !== b.key ? b.name : `Daily tab ${BUYERS.tab}`;
  $('quickInvModal').hidden = false;
  renderQuickInvoice();
  drawIcons();
  if ($('qiEarlier').checked) loadUnpaid(false).then(renderQuickInvoice);
}
$('qiEarlier').addEventListener('change', async () => {
  renderQuickInvoice();
  if ($('qiEarlier').checked) { await loadUnpaid(false); renderQuickInvoice(); }
});
$('qiCopy').addEventListener('click', async () => {
  const text = $('qiText').value;
  if (!text.trim()) return;
  try { await navigator.clipboard.writeText(text); }
  catch { $('qiText').select(); document.execCommand('copy'); }
  toast('Copied the invoice', `Paste it in @${QI.username}'s chat and send.`);
});
$('qiMore').addEventListener('click', () => { $('quickInvModal').hidden = true; openBuyerInvoice(QI.username); });
$('buyersSearch').addEventListener('input', renderBuyers);
$('buyersSort').addEventListener('change', renderBuyers);
$('buyersTab').addEventListener('change', () => loadBuyers());
$('buyersReload').addEventListener('click', () => loadBuyers());
$('buyersInvoice').addEventListener('click', () => $('ledgerInvoice').click());
$('buyersPaidCo').addEventListener('click', () => $('ledgerPaidCo').click());
setInterval(() => { if (!document.hidden) loadBuyers(); }, 45000);
fillBuyersTabs();
renderBuyers();
loadBuyers();
function reloadMonth() {
  Object.assign(DASH, { rows: [], capSource: '', monthTabs: null, monthSummaryDays: [], monthFailed: [], error: '' });
  renderMonthPick();
  loadDash();
}
$('dashMonth').addEventListener('change', () => {
  const picked = $('dashMonth').value;
  DASH.month = picked === monthKey(liveDayStart()) ? '' : picked;
  reloadMonth();
});
$('dashMonthSheet').addEventListener('change', () => {
  const key = monthKey(dashMonthStart());
  const links = { ...(S.monthSheets || {}) };
  const link = $('dashMonthSheet').value.trim();
  if (link) links[key] = link; else delete links[key];
  S.monthSheets = links;
  saveSettings();
  reloadMonth();
});

/* ---------- Google Sheet window ---------- */
const SHEETVIEW = { sheet: '', src: '' };

/** Shows the chosen tab; leaves the sheet alone when nothing changed, so typing in progress is not lost. */
function showSheetTab(force = false) {
  const id = sheetId();
  const gid = $('sheetViewTab').value;
  // A different query, not only #gid, so the frame really loads the other tab.
  const src = `https://docs.google.com/spreadsheets/d/${id}/edit${gid ? `?gid=${gid}#gid=${gid}` : ''}`;
  if (force || SHEETVIEW.src !== src) {
    $('sheetViewFrame').src = src;
    SHEETVIEW.src = src;
  }
}

/** Reads the sheet's tabs and shows today's daily tab (or the one picked before). */
async function loadSheetView(force = false) {
  const id = sheetId();
  for (const node of ['sheetViewFrame', 'sheetViewHelp', 'sheetViewActions']) $(node).hidden = !id;
  $('sheetViewEmpty').hidden = Boolean(id);
  if (!id) {
    $('sheetViewFrame').removeAttribute('src');
    SHEETVIEW.src = '';
    return;
  }
  $('sheetViewOpen').href = `https://docs.google.com/spreadsheets/d/${id}/edit`;
  let tabs = [];
  try {
    tabs = (await (await fetch(`/api/sheet/tabs?id=${encodeURIComponent(id)}`)).json()).tabs ?? [];
  } catch { /* the sheet still opens, on its first tab */ }
  const pick = $('sheetViewTab');
  const keep = SHEETVIEW.sheet === id ? pick.value : '';
  const today = dailyTabName();
  pick.replaceChildren(...tabs.map((t) => el('option', { value: t.gid, text: t.name === today ? `${t.name} (this live day)` : t.name })));
  const todayTab = tabs.find((t) => t.name === today);
  if (keep && tabs.some((t) => t.gid === keep)) pick.value = keep;
  else if (todayTab) pick.value = todayTab.gid;
  $('sheetViewTabWrap').hidden = !tabs.length;
  SHEETVIEW.sheet = id;
  showSheetTab(force);
}

$('sheetViewTab').addEventListener('change', () => showSheetTab());
$('sheetViewReload').addEventListener('click', () => loadSheetView(true));
// A new sheet link in Settings shows right away. The sheet is not reloaded when you come back from
// another browser tab, so your place in it is kept.
$('sheetUrlInput').addEventListener('change', () => loadSheetView());
loadSheetView();

/* ---------- TikTok / Facebook LIVE screen on the page ---------- */
// Shows the window picked for the platform that is on screen (TIKTOK LIVE or FB LIVE), cut to that
// platform's own saved crop. View only. The title and the picked tab switch with the platform.
function renderLiveView() {
  const video = $('liveView');
  const box = $('liveBox');
  const isFb = S.platform === 'facebook';
  const entry = LIVE_BY_PLATFORM[isFb ? 'facebook' : 'tiktok'];
  const stream = entry?.stream || null;
  $('liveTitle').textContent = isFb ? 'FACEBOOK LIVE SCREEN' : 'TIKTOK LIVE SCREEN';
  for (const id of ['readScreenBtn', 'readAreaBtn', 'readNowBtn']) { const b = $(id); if (b) b.hidden = !isFb; }
  $('liveEmptyName').textContent = isFb ? 'Facebook' : 'TikTok';
  video.setAttribute('aria-label', isFb ? 'Facebook live screen' : 'TikTok live screen');
  // The proof screenshot follows the platform on screen when that platform has its own picked tab.
  if (stream && PROOF.stream !== stream) { PROOF.stream = stream; PROOF.video = entry.video; PROOF.smallWarned = false; }
  const live = Boolean(stream);
  if (video.srcObject !== stream) {
    video.srcObject = stream;
    if (live) video.play().catch(() => {});
  }
  box.hidden = !live || !video.videoWidth;
  $('liveEmpty').hidden = !box.hidden;
  $('liveCropBtn').hidden = !live;
  $('livePickText').textContent = live ? 'Change' : 'Show live';
  if (box.hidden) return;
  const c = (isFb ? S.liveViewCropFb : S.liveViewCrop || S.proofCrop) || { x: 0, y: 0, w: 1, h: 1 };
  const ratio = (c.w * video.videoWidth) / (c.h * video.videoHeight);
  // As big as fits the panel without stretching the picture.
  box.style.width = `min(100cqw, ${ratio * 100}cqh)`;
  box.style.aspectRatio = String(ratio);
  Object.assign(video.style, { width: `${100 / c.w}%`, height: `${100 / c.h}%`, left: `${(-100 * c.x) / c.w}%`, top: `${(-100 * c.y) / c.h}%` });
}
/* ---------- Read comments from the shared Facebook tab (OCR) ---------- */
// Splits OCR lines of the Facebook comment list into { name, text } bubbles. Each comment ends with an
// action row ("2h Like Reply"); the lines above it are the bubble: first line = name, the rest = comment.
var FB_NOISE_LINE = /^\W*(view (more|previous|\d+)|write a comment|comment as|most relevant|top comments|all comments|see more)\b|\b\d+\s+repl(y|ies)\b/i;
function ocrNorm(s) { return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
function ocrSim(a, b) {
  a = ocrNorm(a); b = ocrNorm(b);
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}
function parseFbBubbles(lines, scale) {
  const sc = scale || 1;
  const alnum = (t) => (String(t).match(/[\p{L}\p{N}]/gu) || []).length;
  const out = [];
  let pending = [];
  for (const line of lines) {
    const text = String(line.text || '').trim();
    if (/\bLike\b.*\bRe[pg]ly\b/i.test(text) || /\bRe[pg]ly\b.*\bLike\b/i.test(text)) {
      const words = line.words && line.words.length ? line.words : [];
      const metaX = words.length ? Math.min(...words.map((w) => w.bbox.x0)) : (line.bbox ? line.bbox.x0 : 0);
      const xmin = metaX - 14 * sc; // anything left of the comment text is the profile picture
      const kept = [];
      for (const l of pending) {
        const ws = (l.words || []).filter((w) => w.bbox.x0 >= xmin);
        const t = (ws.length || !(l.words || []).length ? (ws.length ? ws.map((w) => w.text).join(' ') : l.text) : '').trim();
        if (alnum(t) >= 2 && !FB_NOISE_LINE.test(t)) kept.push(t);
      }
      pending = [];
      if (kept.length < 2) continue;                                   // cut off at the edge of the box
      if (/^[^\p{L}]*author[^\p{L}]*$/iu.test(kept[0])) continue;       // the Page's own comment
      let name = kept[0].replace(/\s*[·•\-]?\s*(top fan|rising fan|following|follow)\s*$/i, '')
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.)'’]+$/gu, '').trim();
      const msg = kept.slice(1).join(' ').replace(/\s+/g, ' ').trim();
      if (name && msg) out.push({ name, text: msg });
    } else if (text) pending.push(line);
  }
  return out;
}
/** Comments in `now` that were not already in `before` (each earlier one can match only one new one). */
function ocrNewOnes(before, now) {
  const free = before.slice();
  const fresh = [];
  for (const b of now) {
    const i = free.findIndex((p) => ocrSim(p.name, b.name) >= 0.75 && ocrSim(p.text, b.text) >= 0.7);
    if (i >= 0) free.splice(i, 1); else fresh.push(b);
  }
  return fresh;
}

var READ = { on: false, worker: null, loading: null, timer: null, busy: false, prev: null, seq: 0, startAfterCrop: false, seen: 0 };
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the reading tool. It needs internet the first time. Check your connection and try again.'));
    document.head.append(s);
  });
}
async function getOcrWorker() {
  if (READ.worker) return READ.worker;
  if (!READ.loading) {
    READ.loading = (async () => {
      await loadTesseract();
      const worker = await window.Tesseract.createWorker('eng');
      READ.worker = worker;
      return worker;
    })().finally(() => { READ.loading = null; });
  }
  return READ.loading;
}
function setReadStatus(text) {
  const node = $('readStatus');
  if (!node) return;
  node.textContent = text || '';
  node.hidden = !text;
}
function renderReadBtn() {
  const btn = $('readScreenBtn');
  if (!btn) return;
  $('readScreenText').textContent = READ.on ? 'Stop reading' : 'Read from screen';
  btn.classList.toggle('amber', READ.on);
  btn.classList.toggle('cyan', !READ.on);
}
/** One picture of the comments box (the area you drew), made bigger so small letters are read well. */
function captureReadFrame() {
  const entry = LIVE_BY_PLATFORM.facebook;
  const v = entry?.video;
  if (!entry?.stream || !v || !v.videoWidth) return null;
  const c = S.fbReadCrop || { x: 0, y: 0, w: 1, h: 1 };
  const sx = c.x * v.videoWidth, sy = c.y * v.videoHeight, sw = c.w * v.videoWidth, sh = c.h * v.videoHeight;
  const scale = Math.max(1, Math.min(3, 700 / sw, 1400 / sw));
  const canvas = el('canvas', { width: Math.round(sw * scale), height: Math.round(sh * scale) });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(v, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return { canvas, scale };
}
async function readScreenOnce(addAll) {
  if (READ.busy) return;
  if (S.platform !== 'facebook') { stopReading(); return; }
  READ.busy = true;
  try {
    const frame = captureReadFrame();
    if (!frame) { setReadStatus('Click "Show live" and pick the Facebook live tab first.'); return; }
    setReadStatus(READ.worker ? 'Reading the screen…' : 'Getting the reading tool ready (first time only, needs internet)…');
    const worker = await getOcrWorker();
    const result = await worker.recognize(frame.canvas, {}, { blocks: true });
    const lines = result.data.lines || (result.data.blocks || []).flatMap((b) => (b.paragraphs || []).flatMap((p) => p.lines || []));
    const now = parseFbBubbles(lines, frame.scale);
    let fresh;
    if (addAll) fresh = now.filter((b) => !comments.some((c) => c.platform === 'facebook' && ocrSim(c.username, b.name) >= 0.75 && ocrSim(c.message, b.text) >= 0.7));
    else if (READ.prev === null) fresh = []; // the first picture only shows what is already there
    else fresh = ocrNewOnes(READ.prev, now);
    READ.prev = now;
    for (const b of fresh) {
      receiveComment({ platform: 'facebook', id: `ocr_${Date.now()}_${READ.seq++}`, username: b.name, displayName: b.name, message: b.text });
      READ.seen++;
    }
    const clock = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    setReadStatus(`${READ.on ? 'Reading the screen' : 'Read once'} · last read ${clock} · ${now.length} comment${now.length === 1 ? '' : 's'} visible · ${READ.seen} added`);
    if (addAll) toast(fresh.length ? `Added ${fresh.length} comment${fresh.length === 1 ? '' : 's'} from the screen` : 'No new comments found', fresh.length ? 'Click PIN next to a buyer.' : 'Check that the comments are inside the box (Set area) and visible on the Facebook tab.', fresh.length ? 'success' : 'info', 6000);
  } catch (err) {
    console.error(err);
    setReadStatus(`Could not read the screen: ${err?.message || err}`);
    if (READ.on) { stopReading(); toast('Reading stopped', err?.message || String(err), 'error', 8000); }
  } finally {
    READ.busy = false;
  }
}
async function readLoop() {
  if (!READ.on) return;
  await readScreenOnce(false);
  if (READ.on) READ.timer = setTimeout(readLoop, 2500);
}
function startReading() {
  if (READ.on) return;
  READ.on = true;
  READ.prev = null;
  renderReadBtn();
  toast('Reading the Facebook screen', 'Comments that arrive from now on will appear in the list.', 'info', 5000);
  readLoop();
}
function stopReading() {
  READ.on = false;
  clearTimeout(READ.timer);
  renderReadBtn();
}
function needFbTab() {
  if (LIVE_BY_PLATFORM.facebook?.stream) return false;
  toast('Pick the Facebook tab first', 'Click "Show live" and pick the tab of your Facebook live.', 'info', 6000);
  return true;
}
$('readScreenBtn').addEventListener('click', () => {
  if (READ.on) { stopReading(); setReadStatus('Stopped.'); return; }
  if (needFbTab()) return;
  if (!S.fbReadCrop) { READ.startAfterCrop = true; openCrop('read'); return; }
  startReading();
});
$('readAreaBtn').addEventListener('click', () => { if (!needFbTab()) openCrop('read'); });
$('readNowBtn').addEventListener('click', async () => {
  if (needFbTab()) return;
  if (!S.fbReadCrop) { toast('Set the comments area first', 'Click "Set area" and drag a box around the comments.', 'info'); openCrop('read'); return; }
  await readScreenOnce(true);
});
renderReadBtn();

for (const event of ['loadedmetadata', 'resize', 'emptied']) $('liveView').addEventListener(event, renderLiveView);
$('livePickBtn').addEventListener('click', startProofCapture);
$('liveCropBtn').addEventListener('click', () => openCrop('view'));
renderLiveView();

/* Dashboard and Bales replace the live page; opening one closes the other and starts at the top. */
const PAGE_VIEWS = { dashBtn: 'dashModal', baleBtn: 'baleModal', helpBtn: 'helpModal' };
for (const [button, view] of Object.entries(PAGE_VIEWS)) {
  $(button).addEventListener('click', () => {
    for (const other of Object.values(PAGE_VIEWS)) if (other !== view) $(other).hidden = true;
    window.scrollTo(0, 0);
  }, true);
}
$('helpBtn').addEventListener('click', () => { $('helpModal').hidden = false; drawIcons(); });
