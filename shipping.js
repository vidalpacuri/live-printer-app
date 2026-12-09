'use strict';
// Adds the buyer's TikTok username to shipping label PDFs from Seller Center.
// The PDFs are read and changed in this browser. Only the sheet lookup goes through the laptop app.

const ship = {
  labels: [],       // One entry per PDF page.
  sources: [],      // The original file bytes.
  orders: null,     // Order ID to username, from the sheet.
  selected: 0,
  built: null,      // Finished PDF bytes.
  buildVersion: 0,
};

let pdfjsLib = null;

async function loadPdfTools() {
  if (!pdfjsLib) {
    pdfjsLib = await import('./vendor/pdf.mjs');
    pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.mjs';
  }
  if (!window.PDFLib) {
    await new Promise((resolve, reject) => {
      document.head.append(el('script', { src: './vendor/pdf-lib.js', onload: resolve, onerror: () => reject(new Error('Could not load the PDF tool. Restart the app window.')) }));
    });
  }
}

const shipStatus = (text, tone = 'dim') => {
  $('shipStatus').textContent = text;
  $('shipStatus').className = `tiny ${tone}`;
};

/** Reads the Order ID and finds the Signature box on one page. */
async function readLabelPage(page) {
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const parts = items
    .filter((item) => item.str.trim())
    .map((item) => ({ text: item.str, x: item.transform[4], y: viewport.height - item.transform[5], w: item.width, h: item.height }));
  // These PDFs store text in small pieces, even one digit at a time, so rebuild each line by position.
  const lines = new Map();
  for (const part of parts) {
    const key = Math.round(part.y / 3);
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push(part);
  }
  const lineTexts = [...lines.values()].map((line) => line.sort((a, b) => a.x - b.x).map((part) => part.text).join(''));
  const orderId = lineTexts.map((line) => line.match(/Order\s*ID\s*:?\s*(\d{15,20})/i)?.[1]).find(Boolean) ?? '';
  const signature = parts.find((part) => /^\s*Signature/i.test(part.text));
  // Some labels print their own note inside the Signature box, so keep what is already there.
  const existing = signature ? parts.filter((part) => part !== signature && part.y > signature.y - 4 && part.y < signature.y + 44) : [];
  return { orderId, existing, anchor: signature ? { x: signature.x, y: signature.y } : null };
}

/** Tabs that may hold these orders: everything in OVERALL, then the last two weeks of daily tabs. */
function orderTabs() {
  const tabs = ['OVERALL'];
  for (let daysBack = 13; daysBack >= 0; daysBack--) {
    const day = new Date();
    day.setDate(day.getDate() - daysBack);
    tabs.push(`${String(day.getDate()).padStart(2, '0')}${String(day.getMonth() + 1).padStart(2, '0')}`);
  }
  return tabs;
}

const sheetIdOf = (url) => String(url ?? '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? '';

/** The main sheet first, then the other sheets from Settings, such as last month's. */
function orderSheets() {
  const ids = [S.sheetUrl, ...String(S.extraSheetUrls ?? '').split(/[\s,]+/)].map(sheetIdOf).filter(Boolean);
  return [...new Set(ids)];
}

async function loadOrdersFrom(id) {
  const response = await fetch(`/api/sheet/orders?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(orderTabs().join(','))}`);
  if (response.status === 404) throw new Error('The app window needs a restart. Close the start.bat window and open it again.');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data.orders;
}

async function loadOrders() {
  const ids = orderSheets();
  if (!ids.length) throw new Error('Add the Google Sheet link in Settings first.');
  const results = await Promise.allSettled(ids.map(loadOrdersFrom));
  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length === results.length) throw failed[0].reason;
  if (failed.length) toast('One sheet could not be read', 'Check that every sheet in Settings is viewable by anyone with the link.', 'info', 8000);
  // The main sheet wins when the same Order ID is in more than one sheet.
  const orders = {};
  for (const result of results.reverse()) if (result.status === 'fulfilled') Object.assign(orders, result.value);
  return orders;
}

async function loadNotesFrom(sheet) {
  const response = await fetch('/api/sheet/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: S.sheetWriteUrl, sheet, tabs: orderTabs() }),
  });
  if (response.status === 404) throw new Error('The app window needs a restart to read the notes. Close the start.bat window and open it again.');
  const data = await response.json();
  if (!data.ok) throw new Error(data.error);
  return data.notes;
}

/** Other accounts the seller noted on the USERNAME cell, by Order ID. Needs the sheet's script. */
async function loadNotes() {
  if (!S.sheetWriteUrl.trim()) return null;
  const [main, ...others] = orderSheets();
  const notes = (await loadNotesFrom(main ?? '')) ?? {};
  // The other sheets' notes are a bonus: the script may not have access to them.
  for (const result of await Promise.allSettled(others.map(loadNotesFrom))) {
    if (result.status !== 'fulfilled') continue;
    for (const [orderId, list] of Object.entries(result.value ?? {})) if (!notes[orderId]) notes[orderId] = list;
  }
  return notes;
}

/**
 * A note on the USERNAME cell is the other account the buyer checked out with, so the parcel
 * must show it too. A line the seller already labelled, such as "CO Username: abc", keeps that label.
 */
function noteText(notes) {
  const handle = (value) => (/^@?[\w.]+$/.test(value) ? `@${value.replace(/^@+/, '')}` : value);
  return (notes ?? [])
    .flatMap((note) => note.split(/\r?\n/))
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      // "CO:" is short, so the username stays at a readable size in the small Signature box.
      const labelled = line.match(/^([^:]{1,20}):\s*(.+)$/);
      if (labelled) {
        const label = /^co\b/i.test(labelled[1].trim()) ? 'CO' : labelled[1].trim();
        return `${label}: ${handle(labelled[2].trim())}`;
      }
      return /^@?[\w.]+$/.test(line) ? `CO: ${handle(line)}` : line;
    })
    .filter((line, index, all) => all.indexOf(line) === index)
    .join(', ');
}

const userKey = (username) => String(username ?? '').trim().replace(/^@+/, '').toLowerCase();

function applyOrders() {
  for (const label of ship.labels) {
    const order = ship.orders?.[label.orderId];
    // One checkout can cover buyers who mined under different usernames.
    label.people = order?.users ?? (order ? [{ username: order.username, name: order.name }] : []);
    // Notes from the sheet's script, kept with the username whose cell holds them.
    const byUser = {};
    const unmatched = [];
    for (const item of ship.notes?.[label.orderId] ?? []) {
      // An older script version sends only the note text, without the username.
      const note = typeof item === 'string' ? { note: item, username: '' } : item;
      if (note.username) (byUser[userKey(note.username)] ??= []).push(note.note);
      else unmatched.push(note.note);
    }
    label.userNotes = Object.fromEntries(Object.entries(byUser).map(([key, notes]) => [key, noteText(notes)]));
    label.otherNote = noteText(unmatched);
    label.note = [...Object.values(label.userNotes), label.otherNote].filter(Boolean).join(', ');
    if (label.typed) continue;
    label.username = label.people.map((person) => person.username).join(', ');
  }
}

/** The lines below "Signature:": each username, followed by its note. At most three lines fit. */
function signatureLines(label, handles) {
  const lines = [];
  for (const handle of handles) {
    lines.push(`@${handle}`);
    const note = label.userNotes?.[userKey(handle)];
    if (note) lines.push(note);
  }
  if (label.otherNote) lines.push(label.otherNote);
  return lines.length > 3 ? [lines[0], lines[1], lines.slice(2).join(', ')] : lines;
}

async function addShippingFiles(files) {
  const pdfs = [...files].filter((file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
  if (!pdfs.length) {
    shipStatus('Choose a PDF file.', 'amberText');
    return;
  }
  shipStatus('Reading the labels…');
  try {
    await loadPdfTools();
    for (const file of pdfs) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const source = ship.sources.push(bytes) - 1;
      const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      for (let number = 1; number <= doc.numPages; number++) {
        const info = await readLabelPage(await doc.getPage(number));
        ship.labels.push({ source, pageIndex: number - 1, fileName: file.name, username: '', typed: false, ...info });
      }
      await doc.destroy();
    }
    shipStatus('Finding usernames in your sheet…');
    try {
      ship.orders = await loadOrders();
      try {
        ship.notes = await loadNotes();
      } catch (err) {
        ship.notes = null;
        toast('Checkout account notes not added', err.message, 'info', 8000);
      }
      applyOrders();
      shipStatus('');
    } catch (err) {
      applyOrders();
      shipStatus(`${err.message} You can type the usernames below.`, 'amberText');
    }
    renderShipping();
    await rebuildShipping();
  } catch (err) {
    console.error(err);
    shipStatus(`Could not read that PDF: ${err.message}`, 'amberText');
  }
}

/** TikTok names use styled letters and symbols. Styled letters become plain ones, and emoji and symbols go, because they print as blobs. */
function cleanTikTokName(name) {
  return String(name ?? '')
    // Letters inside circles and squares, such as 🅢🅣🅐🅡, which a plain conversion does not cover.
    .replace(/[\u{1F130}-\u{1F149}]/gu, (c) => String.fromCharCode(c.codePointAt(0) - 0x1F130 + 65))
    .replace(/[\u{1F150}-\u{1F169}]/gu, (c) => String.fromCharCode(c.codePointAt(0) - 0x1F150 + 65))
    .replace(/[\u{1F170}-\u{1F189}]/gu, (c) => String.fromCharCode(c.codePointAt(0) - 0x1F170 + 65))
    .normalize('NFKC')
    .replace(/[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{N}\p{P}\p{Zs}\p{Sc}]/gu, '')
    .replace(/[\p{So}\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}️‍⃣]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+\p{P}+$/u, '') // A dot left over after the symbols went, as in "Erlene ."
    .trim();
}

/**
 * The PDF's built-in font only covers basic Latin letters, so the name is drawn by the browser,
 * which has fonts for other alphabets, then placed on the label as a sharp black image.
 */
function nameImage(name, maxWidthPt) {
  const scale = 6; // About 430 dots per inch, finer than the printer.
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const family = 'Arial, "Segoe UI", "Segoe UI Symbol", "Nirmala UI", "Microsoft YaHei", sans-serif';
  const widthAt = (text, pt) => {
    ctx.font = `700 ${pt * scale}px ${family}`;
    return ctx.measureText(text).width / scale;
  };
  let size = 9;
  while (size > 6 && widthAt(name, size) > maxWidthPt) size -= 0.5;
  // A very long name is cut so it stays inside its blank space.
  const letters = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name)].map((part) => part.segment);
  while (letters.length > 1 && widthAt(letters.join(''), size) > maxWidthPt) letters.pop();
  const text = letters.join('');
  const descent = size * 0.3;
  const widthPt = Math.ceil(widthAt(text, size)) + 1;
  const heightPt = Math.ceil(size + descent);
  canvas.width = widthPt * scale;
  canvas.height = heightPt * scale;
  ctx.font = `700 ${size * scale}px ${family}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000';
  ctx.fillText(text, 0, (heightPt - descent) * scale);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = image.data[i] > 110 ? 255 : 0;
  ctx.putImageData(image, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), widthPt, heightPt, descent, size };
}

/** Largest size up to 9pt that fits the blank part of the Signature box. */
function fitStampSize(font, text, maxWidth) {
  let size = 9;
  while (size > 6 && font.widthOfTextAtSize(text, size) > maxWidth) size -= 0.5;
  return size;
}

async function rebuildShipping() {
  const version = ++ship.buildVersion;
  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const output = await PDFDocument.create();
  const font = await output.embedFont(StandardFonts.HelveticaBold);
  const loaded = new Map();
  for (const label of ship.labels) {
    if (!loaded.has(label.source)) loaded.set(label.source, await PDFDocument.load(ship.sources[label.source]));
    const [page] = await output.copyPages(loaded.get(label.source), [label.pageIndex]);
    output.addPage(page);
    // The seller wants this box clean, so the note some labels print in its middle gets a white
    // cover. The same text is in the Receiver address. Delivery Attempts, to its right, is untouched.
    if (label.anchor) {
      for (const part of label.existing.filter((item) => item.x < 135 && item.y > label.anchor.y + 16)) {
        page.drawRectangle({
          x: part.x - 1,
          y: page.getHeight() - part.y - 3,
          width: part.w + 2,
          height: part.h + 4,
          color: rgb(1, 1, 1),
        });
      }
    }
    // A courier layout without a Signature box is left as it is, so nothing covers its barcode.
    // Several usernames are separated by commas, both from the sheet and when typed.
    const handles = label.username.split(',')
      .map((part) => part.replace(/[^\x20-\x7E]/g, '').trim().replace(/^@+/, ''))
      .filter((part, index, all) => part && all.findIndex((other) => userKey(other) === userKey(part)) === index);
    if (handles.length && label.anchor) {
      const nameOf = (handle) => (label.people ?? []).find((person) => userKey(person.username) === userKey(handle))?.name ?? '';
      const name = handles
        .map((handle) => cleanTikTokName(nameOf(handle)))
        .filter((clean, index, all) => clean && all.indexOf(clean) === index && !handles.some((handle) => userKey(handle) === clean.toLowerCase()))
        .join(', ');
      const baseline = page.getHeight() - label.anchor.y;
      label.overlap = false;
      const draw = (full, x, drop, maxWidth) => {
        // Even at the smallest size, a very long name is cut so it stays inside its blank space.
        const size = fitStampSize(font, full, maxWidth);
        let text = full;
        while (text.length > 1 && font.widthOfTextAtSize(text, size) > maxWidth) text = text.slice(0, -1);
        page.drawText(text, { x, y: baseline - drop, size, font, color: rgb(0, 0, 0) });
        checkOverlap(x, x + font.widthOfTextAtSize(text, size), drop, size);
      };
      const checkOverlap = (x, right, drop, size) => {
        const bottom = label.anchor.y + drop;
        const top = bottom - size;
        const notCovered = label.existing.filter((part) => !(part.x < 135 && part.y > label.anchor.y + 16));
        if (notCovered.some((part) => part.x < right && part.x + part.w > x && part.y - part.h < bottom && part.y > top)) label.overlap = true;
      };
      // The name sits beside the word "Signature:" and the username on the line below. Both stay
      // above the note some labels print in the middle of this box.
      if (name) {
        const picture = nameImage(name, 136);
        const x = label.anchor.x + 42;
        page.drawImage(await output.embedPng(picture.dataUrl), {
          x, y: baseline - picture.descent, width: picture.widthPt, height: picture.heightPt,
        });
        checkOverlap(x, x + picture.widthPt, 0, picture.size);
      }
      // Usernames and the notes on them, one per line, above the bottom of the Signature box.
      for (const [index, line] of signatureLines(label, handles).entries()) {
        const drop = 13 + index * 12;
        if (/^[\x20-\x7E]+$/.test(line)) {
          draw(line, label.anchor.x, drop, 108);
        } else {
          const picture = nameImage(line, 108);
          page.drawImage(await output.embedPng(picture.dataUrl), {
            x: label.anchor.x, y: baseline - drop - picture.descent, width: picture.widthPt, height: picture.heightPt,
          });
          checkOverlap(label.anchor.x, label.anchor.x + picture.widthPt, drop, picture.size);
        }
      }
    }
  }
  const bytes = await output.save();
  if (version !== ship.buildVersion) return;
  ship.built = bytes;
  for (const [index, label] of ship.labels.entries()) {
    const row = $('shipList').children[index];
    if (!row) continue;
    row.querySelector('.amberText').textContent = labelProblem(label);
    row.classList.toggle('problem', Boolean(labelProblem(label)));
  }
  await renderShippingPreview();
}

async function renderShippingPreview() {
  if (!ship.built || !ship.labels.length) return;
  const version = ship.buildVersion;
  const doc = await pdfjsLib.getDocument({ data: ship.built.slice() }).promise;
  const page = await doc.getPage(Math.min(ship.selected, doc.numPages - 1) + 1);
  const viewport = page.getViewport({ scale: 2, intent: 'print' });
  const scratch = document.createElement('canvas');
  scratch.width = viewport.width;
  scratch.height = viewport.height;
  // "print" also keeps the preview from stalling when this tab is in the background.
  await page.render({ canvasContext: scratch.getContext('2d'), viewport, intent: 'print' }).promise;
  await doc.destroy();
  if (version !== ship.buildVersion) return;
  const canvas = $('shipCanvas');
  canvas.width = scratch.width;
  canvas.height = scratch.height;
  canvas.getContext('2d').drawImage(scratch, 0, 0);
}

function labelProblem(label) {
  if (!label.orderId) return 'No Order ID found on this label';
  if (!label.anchor) return 'New courier layout: the username will not be added';
  if (!label.username.trim()) return 'Not found in your sheet: type the username';
  if (label.overlap) return 'The username touches other text on this label: check the preview';
  return '';
}

let shipEditTimer;

/** Indexes of the ticked labels, in list order. */
function shipTicked() {
  return ship.labels.map((label, i) => (label.print === false ? -1 : i)).filter((i) => i >= 0);
}

function renderShipCount() {
  const count = ship.labels.length;
  const n = shipTicked().length;
  const printed = ship.labels.filter((label) => label.printedAt).length;
  $('shipPrintText').textContent = n === count ? `Print ${plural(count, 'label')}` : `Print ${n} of ${count} labels`;
  $('shipPrint').disabled = !n;
  $('shipPickRow').hidden = !count;
  $('shipPickText').textContent = `Tick the labels to print: ${n} of ${count} ticked${printed ? ` · ${printed} printed` : ''}`;
}

function renderShipping() {
  const count = ship.labels.length;
  $('shipBody').hidden = !count;
  $('shipActions').hidden = !count;
  renderShipCount();
  $('shipList').replaceChildren(...ship.labels.map((label, index) => {
    const problem = labelProblem(label);
    const tick = el('input', {
      type: 'checkbox',
      class: 'shipTick',
      title: 'Print this label',
      'aria-label': `Print the label for order ${label.orderId || index + 1}`,
      onclick: (event) => event.stopPropagation(),
      onchange: () => {
        label.print = tick.checked;
        row.classList.toggle('skip', !tick.checked);
        renderShipCount();
      },
    });
    tick.checked = label.print !== false;
    const input = el('input', {
      value: label.username,
      placeholder: 'TikTok username',
      spellcheck: 'false',
      autocomplete: 'off',
      'aria-label': `Username for order ${label.orderId || index + 1}`,
      onclick: (event) => event.stopPropagation(),
      oninput: () => {
        label.username = input.value;
        label.typed = true;
        note.textContent = labelProblem(label);
        row.classList.toggle('problem', Boolean(labelProblem(label)));
        clearTimeout(shipEditTimer);
        shipEditTimer = setTimeout(rebuildShipping, 300);
      },
    });
    const note = el('div', { class: 'tiny amberText', text: problem });
    const row = el('li', {
      class: `shipRow${index === ship.selected ? ' selected' : ''}${problem ? ' problem' : ''}${label.print === false ? ' skip' : ''}`,
      onclick: () => {
        ship.selected = index;
        for (const [i, item] of [...$('shipList').children].entries()) item.classList.toggle('selected', i === index);
        renderShippingPreview();
      },
    },
    tick,
    el('div', {},
      label.printedAt ? el('div', { class: 'tiny okText', text: `✓ Printed ${new Date(label.printedAt).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}` }) : null,
      el('div', { class: 'mono tiny', text: label.orderId || 'No Order ID' }),
      el('div', { class: 'dim tiny', text: label.fileName }),
      label.note ? el('div', { class: 'tiny cyanText', text: label.note }) : null,
      note),
    input);
    return row;
  }));
  drawIcons();
}

function shippingBlobUrl() {
  return URL.createObjectURL(new Blob([ship.built], { type: 'application/pdf' }));
}

// Shipping labels never print without the preview: it shows the label, the printer and that
// printer's paper size from Windows, and the Print button stays off unless the paper is 100x150.
const SHIP_PAPER = (p) => Boolean(p) && Math.min(p.width, p.height) >= 95 && Math.min(p.width, p.height) <= 105 && Math.max(p.width, p.height) >= 140 && Math.max(p.width, p.height) <= 155;
const shipPreview = { printers: [], paper: undefined, ready: undefined, token: 0 };

async function printShipping() {
  if (!ship.built) return;
  const ticked = shipTicked();
  if (!ticked.length) { toast('No label ticked', 'Tick the labels you want to print.', 'info', 6000); return; }
  $('shipPrintModal').hidden = false;
  $('spRoll').checked = S.rollLoaded === 'shipping';
  $('spGoText').textContent = `Print ${plural(ticked.length, 'label')}`;
  drawIcons();
  const select = $('spPrinter');
  select.replaceChildren(el('option', { value: '', text: 'Loading printers…' }));
  shipPreview.paper = undefined;
  renderShipGo();
  // The first label, as it will print.
  try {
    await loadPdfTools();
    const doc = await pdfjsLib.getDocument({ data: ship.built.slice() }).promise;
    const first = ship.labels[ticked[0]];
    $('spPages').textContent = `${ticked.length === ship.labels.length ? 'All' : `${ticked.length} of ${ship.labels.length}`} labels ticked. First: ${first.username ? `@${first.username.replace(/^@+/, '')}` : first.orderId || `label ${ticked[0] + 1}`}`;
    const page = await doc.getPage(ticked[0] + 1);
    const viewport = page.getViewport({ scale: 1.5, intent: 'print' });
    const canvas = $('spCanvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport, intent: 'print' }).promise;
    await doc.destroy();
  } catch { /* the preview picture is only a help */ }
  try { shipPreview.printers = (await (await fetch('/api/printers')).json()).printers ?? []; } catch { shipPreview.printers = []; }
  const names = shipPreview.printers;
  const guess = names.includes(S.shipPrinter) ? S.shipPrinter : names.find((n) => /ship|100\s*x\s*150|a6/i.test(n)) || '';
  select.replaceChildren(el('option', { value: '', text: names.length ? 'Pick the shipping-label printer…' : 'No Windows printers found' }), ...names.map((n) => el('option', { value: n, text: n })));
  select.value = guess;
  await checkShipPaper();
}

async function checkShipPaper() {
  const name = $('spPrinter').value;
  const token = ++shipPreview.token;
  const out = $('spPaper');
  shipPreview.paper = undefined;
  checkShipReady(name);
  out.className = 'spPaper';
  out.textContent = name ? 'Checking the paper size…' : 'Pick the printer that is set to 100×150 mm.';
  renderShipGo();
  if (!name) return;
  let paper = null;
  try {
    const res = await fetch(`/api/printer-paper?name=${encodeURIComponent(name)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.status);
    paper = data.paper;
  } catch (err) {
    if (token !== shipPreview.token) return;
    shipPreview.paper = false;
    out.className = 'spPaper bad';
    out.textContent = `Could not check this printer: ${err.message}`;
    renderShipGo();
    return;
  }
  if (token !== shipPreview.token) return;
  shipPreview.paper = paper;
  if (!paper) {
    out.className = 'spPaper unknown';
    out.textContent = 'Windows does not say this printer\'s paper size. Make sure its Printing preferences are 100×150 mm before printing.';
  } else if (SHIP_PAPER(paper)) {
    out.className = 'spPaper ok';
    out.textContent = `✓ Paper: ${paperLabel(paper)}. Right for shipping labels.`;
  } else {
    out.className = 'spPaper bad';
    out.textContent = `✗ This printer is set to ${paperLabel(paper)}${Math.max(paper.width, paper.height) <= 60 ? ' (sticker size)' : ''}. The labels would print the wrong size. Pick the 100×150 shipping printer.`;
  }
  renderShipGo();
}

/** "100mm x 150mm", from the paper's name in Windows, or the size rounded to whole mm. */
function paperLabel(p) {
  const size = `${Math.round(p.width)} × ${Math.round(p.height)} mm`;
  return p.name && /\d/.test(p.name) ? p.name : p.name ? `${p.name} (${size})` : size;
}

function renderShipGo() {
  const p = shipPreview.paper;
  // undefined: still checking. false: the check failed. null: Windows does not say.
  const paperOk = p === null || SHIP_PAPER(p);
  $('spGo').disabled = !($('spPrinter').value && paperOk && shipPreview.ready === true && $('spRoll').checked);
}

/** What is wrong with the printer, in plain words, or '' when Windows says it is ready. */
function shipPrinterProblem(st) {
  if (st.jobs?.length) {
    return `${plural(st.jobs.length, 'print job')} still stuck in the Windows print queue (${st.jobs.map((j) => `${j.name}: ${j.status}`).join('; ')}). Open Settings → Printers & scanners → this printer → Open print queue → Cancel all. If one stays on "Deleting", restart the laptop.`;
  }
  const s = String(st.status || 'Normal');
  if (/^(Normal|Printing|Processing|Busy|WarmingUp|0)$/i.test(s)) return '';
  const words = {
    Offline: 'The printer is off or unplugged. Turn it on and plug the USB cable in.',
    PaperOut: 'The printer is out of labels. Load the 100×150 roll.',
    PaperJam: 'Labels are jammed. Open the cover and fix the roll.',
    DoorOpen: 'The cover is open. Close it until it clicks.',
    Paused: 'The printer is paused in Windows. Open its print queue and resume it.',
    Error: 'The printer reports an error. Check its light: if red, open and close the cover, push the guides against the roll, then hold the feed button until the light is GREEN.',
  };
  const key = Object.keys(words).find((k) => new RegExp(k, 'i').test(s));
  return key ? words[key] : `Windows says the printer is "${s}". Check the printer, then click Check again.`;
}

async function shipPrinterState(name) {
  const res = await fetch(`/api/printer-status?name=${encodeURIComponent(name)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.status);
  return data;
}

async function checkShipReady(name = $('spPrinter').value) {
  const out = $('spStatus');
  shipPreview.ready = undefined;
  out.className = 'spPaper';
  out.textContent = name ? 'Checking that the printer is ready…' : '';
  $('spRecheck').hidden = true;
  renderShipGo();
  if (!name) return;
  let problem;
  try { problem = shipPrinterProblem(await shipPrinterState(name)); } catch (err) { problem = `Could not check the printer: ${err.message}`; }
  if ($('spPrinter').value !== name) return;
  shipPreview.ready = !problem;
  out.className = `spPaper ${problem ? 'bad' : 'ok'}`;
  out.textContent = problem ? `✗ Not ready: ${problem}` : '✓ Printer ready: no error and nothing stuck in its queue.';
  $('spRecheck').hidden = false;
  renderShipGo();
}
$('spRecheck').addEventListener('click', () => checkShipReady());

$('spPrinter').addEventListener('change', checkShipPaper);
$('spRoll').addEventListener('change', renderShipGo);
$('spGo').addEventListener('click', () => {
  const printer = $('spPrinter').value;
  if (!printer || $('spGo').disabled) return;
  if (S.shipPrinter !== printer) changeSetting('shipPrinter', printer);
  if (S.rollLoaded !== 'shipping') changeSetting('rollLoaded', 'shipping');
  closeModals();
  const ticked = shipTicked();
  const waiting = ticked.filter((i) => labelProblem(ship.labels[i])).length;
  if (waiting) toast(`${plural(waiting, 'label')} without a username`, 'They will print without one. Check the list if that is not what you want.', 'info', 8000);
  printShippingDirect(printer, ticked);
});
$('spWindow').addEventListener('click', async () => {
  if (!$('spRoll').checked) { toast('Tick the box first', 'Load the 100×150 shipping roll, then tick the box.', 'info', 6000); return; }
  if (S.rollLoaded !== 'shipping') changeSetting('rollLoaded', 'shipping');
  closeModals();
  // Its own browser window (a separate profile without auto-print), so the real print preview always opens.
  try {
    await loadPdfTools();
    const src = await PDFLib.PDFDocument.load(ship.built);
    const picked = await PDFLib.PDFDocument.create();
    const ticked = shipTicked();
    for (const page of await picked.copyPages(src, ticked)) picked.addPage(page);
    const res = await fetch('/api/ship-window', { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: await picked.save() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 404 && !data.error ? 'The app is an old version: close its black window and open it again' : data.error || `The app answered ${res.status}`);
    toast(
      `${plural(ticked.length, 'label')} opened in their own window`,
      'Check the print preview there: Destination Flash Label Shipping, paper 100mm x 150mm, Scale Default. After printing, untick the labels that came out.',
      'info',
      15000,
    );
  } catch (err) {
    toast('Could not open the print preview window', err.message, 'error', 12000);
  }
});

// Sends the ticked labels straight to the chosen Windows printer in ONE job, the way Chrome's print
// window does: actual size (like "Scale: Default"), one picture dot per printer dot, pure black and
// white so barcodes stay sharp. The printer must be ready first, and the app follows the job: at a
// printer error it cancels the job at once, so the labels not yet sent are not printed.
let shipPrinting = false;
const shipSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One label page as a sharp black-and-white picture at the printer's own dots per inch. */
async function shipPagePicture(doc, pageNumber, dpi) {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: dpi / 72, intent: 'print' });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, intent: 'print' }).promise;
  // A thermal head prints black or nothing: grey edges become clean dots instead of speckles.
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 < 160 ? 0 : 255;
    d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/** Follows the job: { state: 'done' | 'error' | 'stuck', status, pagesPrinted }. */
async function followShipJob(printer, id, count, onProgress) {
  const until = Date.now() + 60000 + count * 45000;
  let errors = 0;
  let last = { pagesPrinted: 0 };
  while (Date.now() < until) {
    await shipSleep(1200);
    let r;
    try {
      const res = await fetch(`/api/print-job?printer=${encodeURIComponent(printer)}&id=${id}`);
      r = await res.json();
      if (!res.ok) throw new Error(r.error || res.status);
    } catch { continue; }
    last = r;
    onProgress?.(r);
    if (r.state === 'done') return r;
    // An error must still be there on the next check, so a short blip does not stop the job.
    if (r.state === 'error' && ++errors >= 2) return r;
    if (r.state !== 'error') errors = 0;
  }
  return { state: 'stuck', status: 'not finished in time', pagesPrinted: last.pagesPrinted || 0 };
}

async function printShippingDirect(printer, indices = shipTicked()) {
  if (shipPrinting || !indices.length) return;
  shipPrinting = true;
  const nameOf = (i) => {
    const label = ship.labels[i];
    return label.username.trim() ? `@${label.username.trim().replace(/^@+/, '')}` : label.orderId || `label ${i + 1}`;
  };
  let stopped = '';
  let sentBefore = 0;
  try {
    const problem = shipPrinterProblem(await shipPrinterState(printer));
    if (problem) throw new Error(problem);
    const paper = shipPreview.paper || (await (await fetch(`/api/printer-paper?name=${encodeURIComponent(printer)}`)).json()).paper;
    const dpi = paper?.dpi || 203;
    toast(`Preparing ${plural(indices.length, 'label')}…`, `Actual size, sharp black and white at ${dpi} DPI.`, 'info', 60000);
    await loadPdfTools();
    const doc = await pdfjsLib.getDocument({ data: ship.built.slice() }).promise;
    const pages = [];
    try {
      for (const i of indices) pages.push(await shipPagePicture(doc, i + 1, dpi));
    } finally {
      await doc.destroy();
    }
    const docName = `Shipping labels ${new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    const res = await fetch('/api/print-direct', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ printer, pages, docName, dpi }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `The app answered ${res.status}`);
    toast(`Printing ${plural(indices.length, 'label')} on ${printer}…`, 'Printing stops at once if the printer reports an error.', 'info', 130000);
    if (data.jobId != null) {
      const r = await followShipJob(printer, data.jobId, indices.length, (p) => {
        if (p.state === 'printing' && p.pagesPrinted) toast(`Printing on ${printer}…`, `Windows has sent ${p.pagesPrinted} of ${indices.length} labels to the printer.`, 'info', 130000);
      });
      if (r.state !== 'done') {
        await fetch('/api/print-job/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ printer, id: data.jobId }) }).catch(() => {});
        sentBefore = Math.min(r.pagesPrinted || 0, indices.length);
        stopped = r.state === 'error'
          ? `The printer reported "${r.status}", so the rest of the job was cancelled. ${shipPrinterProblem({ status: 'Error' })}`
          : 'The job did not finish in time, so it was cancelled. Check the printer.';
      }
    }
  } catch (err) {
    stopped = err.message;
  } finally {
    shipPrinting = false;
  }
  if (stopped) {
    const maybe = sentBefore ? ` Windows had sent ${sentBefore} of ${indices.length} labels before it stopped (${indices.slice(0, sentBefore).map(nameOf).join(', ')}); check which came out and untick those.` : '';
    toast('Shipping labels stopped', `${stopped}${maybe} Fix the printer, then click Print: only the ticked labels print.`, 'error', 40000);
    renderShipping();
    return;
  }
  for (const i of indices) { ship.labels[i].printedAt = Date.now(); ship.labels[i].print = false; }
  renderShipping();
  toast(`${plural(indices.length, 'label')} printed on ${printer}`, `${indices.map(nameOf).join(', ')}. Going live next? Load the 50×30 roll and pick Live stickers.`, 'success', 12000);
}

/** Fills the Shipping printer list in Settings with this laptop's printers. */
async function loadShipPrinters() {
  const select = $('shipPrinterSelect');
  if (!select) return;
  let printers = [];
  try { printers = (await (await fetch('/api/printers')).json()).printers ?? []; } catch { /* list stays short */ }
  if (S.shipPrinter && !printers.includes(S.shipPrinter)) printers.push(S.shipPrinter);
  select.replaceChildren(
    el('option', { value: '', text: 'Choose in the print preview' }),
    ...printers.map((name) => el('option', { value: name, text: name })),
  );
  select.value = S.shipPrinter ?? '';
}
loadShipPrinters();

$('shipPrint').addEventListener('click', printShipping);
$('shipAll').addEventListener('click', () => { for (const label of ship.labels) label.print = true; renderShipping(); });
$('shipNone').addEventListener('click', () => { for (const label of ship.labels) label.print = false; renderShipping(); });
$('shipSave').addEventListener('click', () => {
  if (!ship.built) return;
  const url = shippingBlobUrl();
  el('a', { href: url, download: `shipping-labels-${new Date().toISOString().slice(0, 10)}.pdf` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
});
$('shipClear').addEventListener('click', () => {
  ship.labels = [];
  ship.sources = [];
  ship.built = null;
  ship.selected = 0;
  ship.buildVersion += 1;
  shipStatus('');
  renderShipping();
});
$('shipFile').addEventListener('change', async () => {
  const { files } = $('shipFile');
  await addShippingFiles(files);
  $('shipFile').value = '';
});
for (const type of ['dragenter', 'dragover']) {
  $('shipDrop').addEventListener(type, (event) => {
    event.preventDefault();
    $('shipDrop').classList.add('over');
  });
}
for (const type of ['dragleave', 'drop']) {
  $('shipDrop').addEventListener(type, () => $('shipDrop').classList.remove('over'));
}
$('shipDrop').addEventListener('drop', (event) => {
  event.preventDefault();
  addShippingFiles(event.dataTransfer.files);
});
