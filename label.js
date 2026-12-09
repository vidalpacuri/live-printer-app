'use strict';
// Comment parsing and label drawing, matching the original MYMP app.

const Label = (() => {
  /* ---------- names ---------- */

  function nameFromHandle(handle) {
    const clean = String(handle).replace(/^@+/, '').trim();
    if (!clean || clean.toLowerCase().includes('buyer')) return 'Buyer';
    const noDigits = clean.replace(/([a-zA-Z])\d{2,6}$/, '$1');
    const parts = (noDigits.length >= 2 ? noDigits : clean).split(/[._\-]+/).filter(Boolean);
    if (!parts.length) return clean.charAt(0).toUpperCase() + clean.slice(1);
    return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
  }

  function isValidHandle(handle) {
    if (typeof handle !== 'string') return false;
    const clean = handle.trim().replace(/^@+/, '');
    if (!clean || ['buyer', 'unknown', 'undefined', 'null'].includes(clean.toLowerCase())) return false;
    return /^[a-zA-Z0-9._]{2,24}$/.test(clean);
  }

  /* ---------- comment rules ---------- */

  const MINE_TAG = /(?:\b|(?<=\d))(?:mine|kuha|pamine|pa-?mine|get|avail\w*|akin|lock(?:ed)?|lak|lok|lck|lk|grab(?:bed)?|grb|auto(?:\s*lock(?:ed)?)?|al)(?=\d|\b)|\b\d{2,4}\b|(?:^|[^a-z0-9])(?:[lgam][\s.\-_:#]*\d{1,4}(?![a-z])|\d{1,4}[.\-_]?[lgam](?![a-z0-9]))/i;
  const MINE_STRICT = /^\s*(?:\d{1,4}\s*(?=[a-z]))?(?:mine|kuha|pamine|pa[\s-]?mine|avail(?:able)?|get|akin|reserve|order|item|code|lock(?:ed)?|lak|lok|lck|lk|grab(?:bed)?|grb|auto(?:\s*lock(?:ed)?)?|al|[lgam][\s.\-_:#]*\d{1,4}(?![a-z])|\d{1,4}[.\-_]?[lgam](?![a-z0-9]))(?=\d|\b)/i;

  const isMineComment = (text) => MINE_TAG.test(text);
  const priceTag = (text) => text.match(/\b(\d{2,4})\b/)?.[1] ?? null;

  /* ---------- paste parser: turns copied comment text into a buyer ---------- */

  const NOISE = /[\s -⁯⸀-⹿\\'!"#$%&()*+,\-./:;<=>?[\]^_`{|}~📌📍⭐🔥💬👑💎🔴⚫⚪🟡🟢🔹🔸✨]+/u;
  const edgeNoiseStart = new RegExp(`^${NOISE.source}`, 'u');
  const edgeNoiseEnd = new RegExp(`${NOISE.source}$`, 'u');
  const trimNoise = (text) => text.replace(edgeNoiseStart, '').replace(edgeNoiseEnd, '').trim();

  const stripBadges = (text) => text
    .replace(/[•·|]\s*(?:follow|following|creator|host|moderator|friends?|1st|top\s*\d+|lv\.?\s*\d+|\d+[smhdw]?\b).*$/i, '')
    .replace(/\s+(?:follow|following)\s*$/i, '')
    .trim();

  function isChromeLine(line) {
    const text = trimNoise(line).toLowerCase();
    if (!text || /^\[(?:pinned|pin|naka-?pin|na-?pin)\]$/i.test(text)) return true;
    return /^(pinned(\s*(?:comment|by|ni|ng|from).*)?|host\s*pinned.*|naka-?pin.*|na-?pin.*|i-?pin.*|reply|replies|view\s*replies|like|share|translate|top\s*fan.*|moderator.*|subscriber.*|super\s*fan.*|follow.*|following.*|shared\s*the\s*live.*|joined\s*the\s*live.*|sent\s*rose.*|live\s*chat.*|tap\s*to\s*like.*)$/i.test(text)
      || /^(pinned|pin|komento|mensahe)$/i.test(text);
  }

  const NOT_NAMES = new Set(['mine', 'kuha', 'pamine', 'pa-mine', 'avail', 'get', 'akin', 'lock', 'locked', 'lak', 'autolock', 'grab', 'steal', 'reserve', 'order', 'code', 'item', 'hello', 'hi', 'hm', 'how', 'much', 'size', 'color', 'lp', 'price', 'buyer', 'live', 'chat', 'po', 'sis', 'maam', 'mam', 'mi']);

  function stripPinPrefix(raw) {
    let text = raw.trim();
    text = text.replace(/^\s*\[(?:pinned|pin|naka-?pin|na-?pin)\]\s*[:：\-–—|/•·]*\s*/i, '');
    text = text.replace(/^[^\w@]*?(?:pinned\s*(?:comment)?(?:\s*(?:by|ni|ng|from)\s+[^\n:：\-–—|>•·/]+)?|pin\s*(?:comment)?(?:\s*(?:by|ni|ng|from)\s+[^\n:：\-–—|>•·/]+)?|host\s+pinned|naka-?pin(?:\s*(?:ng|ni|na\s+komento|ang\s+komento))?(?:\s+[^\n:：\-–—|>•·/]+)?|na-?pin(?:\s*(?:ng|ni|na\s+komento|ang\s+komento))?(?:\s+[^\n:：\-–—|>•·/]+)?)\s*[:：\-–—|>•·/]*\s*/i, '').trim();
    return text.replace(/\b(?:top\s*\d+|lv\.?\s*\d+|level\s*\d+|vip\s*\d*|moderator|subscriber|super\s*fan|team\s*\w+|friends?|follower|new\s*follower)\b[:\s-]*/gi, '').trim();
  }

  const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function priceFrom(text, fallback) {
    const inRange = (value) => value > 0 && value <= 50000;
    const marked = text.match(/(?:[₱Pp]|php|pesos?)\s*(\d{2,5})\b/i) || text.match(/\b(\d{2,5})\s*(?:[₱Pp]|php|pesos?)\b/i);
    if (marked) return inRange(+marked[1]) ? +marked[1] : fallback;
    const m = text.match(/(?:mine|kuha|avail|get|pamine|pa-mine|akin|item|code)\s*(?:mi\s*|po\s*|sis\s*)?(\d{2,5})\b/i) || text.match(/\b(\d{2,5})\b/);
    return m && inRange(+m[1]) ? +m[1] : fallback;
  }

  function parseComment(input, platform = 'tiktok', fallbackPrice = 280) {
    if (!input || typeof input !== 'string') {
      return { username: platform === 'tiktok' ? '@buyer' : 'Buyer', displayName: 'Buyer', comment: 'mine', price: fallbackPrice, detected: false, platform };
    }
    const cleaned = stripPinPrefix(input.trim());
    const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).filter((l) => !isChromeLine(l));
    let username = '';
    let displayName = '';
    let comment = '';
    let price = fallbackPrice;

    const toUser = (name) => {
      const value = name.trim();
      if (value.startsWith('@')) { username = value; displayName = displayName || nameFromHandle(value); return; }
      if (value.includes(' ')) {
        displayName = value;
        username = `@${value.toLowerCase().replace(/[^a-z0-9_]/g, '.')}`;
        return;
      }
      username = platform === 'tiktok' ? `@${value}` : value;
      displayName = nameFromHandle(username);
    };

    if (lines.length >= 2) {
      const first = stripBadges(lines[0]);
      const second = stripBadges(lines[1]);
      const paren = first.match(/^([^()]+?)\s*\(@?([a-zA-Z0-9_.]+)\)$/);
      const inline = first.match(/^(.+?)\s+@([a-zA-Z0-9_.]{2,30})$/);
      if (paren) {
        username = `@${paren[2]}`;
        displayName = paren[1].trim();
        comment = lines.slice(1).join(' ');
      } else if (inline) {
        displayName = inline[1].trim();
        username = `@${inline[2]}`;
        comment = lines.slice(1).join(' ');
      } else if (lines.length >= 3 && /^@?[a-zA-Z0-9_.]{2,30}$/.test(second) && !NOT_NAMES.has(second.toLowerCase().replace(/^@/, ''))) {
        displayName = first;
        username = second.startsWith('@') ? second : `@${second}`;
        comment = lines.slice(2).join(' ');
      } else {
        const name = first.replace(/^[^\w@]+/, '').trim();
        if (!NOT_NAMES.has(name.toLowerCase().replace(/^@/, '')) && name.length < 40) {
          toUser(name);
          comment = lines.slice(1).join(' ');
        }
      }
    }

    const joined = lines.length ? lines.join(' ').trim() : cleaned;

    if (!username) {
      const m = joined.match(/^([a-zA-Z0-9\s._\-]{2,35})\s*(?:\(@?([a-zA-Z0-9_.]{2,30})\)|@([a-zA-Z0-9_.]{2,30}))\s*[:：\-–—|>•·]?\s*(.*)$/i);
      if (m && !NOT_NAMES.has(m[1].trim().toLowerCase()) && (m[2] || m[3])) {
        username = `@${m[2] || m[3]}`;
        displayName = m[1].trim();
        comment = m[4]?.trim() || 'mine';
      }
    }
    if (!username) {
      const m = joined.match(/^([^\n:：\-–—|>•·]{2,40})\s*[:：\-–—|>•·]\s*(.+)$/i);
      if (m) {
        const name = trimNoise(m[1]).trim();
        if (!NOT_NAMES.has(name.toLowerCase().split(/\s+/)[0])) {
          const paren = name.match(/^([^()]+?)\s*\(@?([a-zA-Z0-9_.]+)\)$/);
          if (paren) { username = `@${paren[2]}`; displayName = paren[1].trim(); } else toUser(name);
          comment = m[2].trim();
        }
      }
    }
    if (!username) {
      const m = joined.match(/@([a-zA-Z0-9_.]{2,30})/);
      if (m) {
        const handle = m[1].replace(/\.+$/, '');
        username = `@${handle}`;
        const at = joined.indexOf(`@${handle}`);
        if (at > 0) {
          const before = trimNoise(joined.slice(0, at)).trim();
          if (before.length >= 2 && before.length <= 30 && !NOT_NAMES.has(before.toLowerCase())) displayName = before;
        }
        // Only a name typed before the @ is text to remove. One made from the handle would cut the handle apart.
        let rest = displayName ? joined.replace(new RegExp(escapeRegex(displayName), 'i'), '') : joined;
        if (!displayName) displayName = nameFromHandle(username);
        rest = rest.replace(new RegExp(`\\(@?${escapeRegex(handle)}\\)`, 'i'), '');
        rest = rest.replace(new RegExp(`(?:\\b(?:by|from|ni|kay|to|for|at)\\s+)?@?${escapeRegex(handle)}\\b`, 'i'), '');
        comment = rest.replace(/^[:：\-–—|>•·/,\s]+|[:：\-–—|>•·/,\s]+$/g, '').trim() || 'mine';
      }
    }
    if (!username) {
      const m = joined.match(/^([a-zA-Z0-9_.]{2,30}|[a-zA-Z]{2,20}(?:\s+[a-zA-Z]{2,20}){1,3})\s+(?:mine\s*|kuha\s*|avail\s*|get\s*|pamine\s*)?(?:[₱Pp]|php)?\s*(\d{2,5})$/i);
      if (m && !NOT_NAMES.has(m[1].toLowerCase())) {
        toUser(m[1]);
        price = parseInt(m[2], 10);
        comment = `mine ${price}`;
      }
    }
    if (!username) {
      const m = joined.match(/^(?:[₱Pp]|php)?\s*(\d{2,5})\s+([a-zA-Z0-9_.]{2,30}|[a-zA-Z]{2,20}(?:\s+[a-zA-Z]{2,20}){1,2})$/i);
      if (m && !NOT_NAMES.has(m[2].toLowerCase())) {
        price = parseInt(m[1], 10);
        toUser(m[2]);
        comment = `mine ${price}`;
      }
    }
    if (!username) {
      const m = joined.match(/^(.*?)\s+(?:by|from|ni|kay|para\s+kay)\s+([a-zA-Z0-9_.]{2,30}|[a-zA-Z]{2,20}(?:\s+[a-zA-Z]{2,20}){1,3})$/i);
      if (m && m[2] && !NOT_NAMES.has(m[2].toLowerCase())) {
        toUser(m[2]);
        comment = m[1].trim();
      }
    }
    if (!username) {
      const m = joined.match(/^([a-zA-Z0-9_.]{2,30}|[a-zA-Z]{2,20}(?:\s+[a-zA-Z]{2,20}){1,2})$/);
      if (m && !NOT_NAMES.has(m[1].toLowerCase()) && !/^\d+$/.test(m[1])) {
        toUser(m[1]);
        comment = 'mine';
      }
    }
    if (!username) {
      const m = joined.match(/^([a-zA-Z0-9_.]{2,30}|[a-zA-Z]{2,20}(?:\s+[a-zA-Z]{2,20}){1,3})\s+(.+)$/i);
      if (m && !NOT_NAMES.has(m[1].toLowerCase())) {
        toUser(m[1]);
        comment = m[2].trim();
      }
    }
    if (!username) {
      const m = joined.match(/^(.*?)\s+(?:[-–—|/•·:]\s*|\s+)([a-zA-Z0-9_.]{2,30}|[a-zA-Z]{2,20}(?:\s+[a-zA-Z]{2,20}){1,3})$/i);
      if (m && m[2] && !NOT_NAMES.has(m[2].toLowerCase()) && !/^\d+$/.test(m[2])) {
        toUser(m[2]);
        comment = m[1].trim();
      }
    }

    comment = (comment || joined).replace(/^[:\s\-–—|>•·/]+/, '').replace(/[:\s\-–—|>•·/]+$/, '').trim();
    let scan = comment;
    if (username) scan = scan.replace(new RegExp(`@?${escapeRegex(username.replace('@', ''))}`, 'gi'), '').trim();

    price = priceFrom(scan, price);

    const detected = Boolean(username && username !== '@buyer' && username !== 'Buyer');
    if (username) {
      displayName = displayName || nameFromHandle(username);
    } else {
      username = platform === 'tiktok' ? '@buyer' : 'Facebook Buyer';
      displayName = 'Buyer';
    }
    if (!comment || comment === username) comment = `mine ${price}`;
    return { username, displayName, comment, price, detected, platform: username.startsWith('@') ? 'tiktok' : platform };
  }

  /* ---------- QR destination ---------- */

  function qrTarget(s, buyer) {
    // Screenshot Proof: the QR opens the picture of the live taken when this buyer was pinned.
    if (s.qrType === 'proof') {
      if (buyer?.proofUrl) return { url: buyer.proofUrl, label: (s.qrLabel || 'PROOF').trim() };
      return qrTarget({ ...s, qrType: 'fb_page', qrCustomUrl: '', qrLabel: '' });
    }
    const host = (s.hostHandle || '@yourshop').trim();
    const bare = host.replace(/^@+/, '') || 'yourshop';
    const type = s.qrType || 'fb_page';
    const custom = (s.qrCustomUrl || '').trim();
    const withScheme = (url) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const isName = (text) => !text.includes('/') && !text.includes('.');
    if (type === 'fb_page') {
      const label = (s.qrLabel || 'FB PAGE').trim();
      if (!custom) return { url: `https://www.facebook.com/${bare}`, label };
      if (isName(custom)) return { url: `https://www.facebook.com/${custom.replace(/^@+/, '')}`, label };
      return { url: withScheme(custom), label };
    }
    if (type === 'tiktok_profile') {
      const label = (s.qrLabel || 'TIKTOK').trim();
      if (!custom) return { url: `https://www.tiktok.com/@${bare}`, label };
      if (isName(custom)) return { url: `https://www.tiktok.com/@${custom.replace(/^@+/, '')}`, label };
      return { url: withScheme(custom), label };
    }
    return { url: custom ? withScheme(custom) : `https://www.facebook.com/${bare}`, label: (s.qrLabel || 'SCAN ME').trim() };
  }

  /* ---------- drawing helpers ---------- */

  const FONT = '"Plus Jakarta Sans", Arial, sans-serif';
  const images = new Map();

  function loadImage(src) {
    if (!images.has(src)) {
      images.set(src, new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => { images.delete(src); resolve(null); };
        img.src = src;
      }));
    }
    return images.get(src);
  }

  // The phone app has no laptop server, so it draws the QR code itself.
  const qrImage = (url, size) => (window.PHONE_APP && window.QRCode
    ? window.QRCode.toDataURL(url, { width: size, margin: 1, errorCorrectionLevel: 'M' }).then(loadImage, () => null)
    : loadImage(`/api/qr?width=${size}&text=${encodeURIComponent(url)}`));

  function formatDate(date, format = 'full_date') {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const pad = (v) => String(v).padStart(2, '0');
    const time = `${pad(d.getHours() % 12 || 12)}:${pad(d.getMinutes())} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
    if (format === 'compact') return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${String(d.getFullYear()).slice(-2)} ${time}`;
    const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()];
    return `${month} ${pad(d.getDate())}, ${d.getFullYear()} ${time}`;
  }


  function clock(ctx, x, y, r, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, 1.3 * (r / 7.5));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - r * 0.55);
    ctx.moveTo(x, y);
    ctx.lineTo(x - r * 0.45, y + r * 0.05);
    ctx.stroke();
    ctx.restore();
  }

  function pill(ctx, x, y, w, h, r, fill, stroke, lineWidth = 1) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
    ctx.restore();
  }

  /** Thermal heads cannot print a tinted logo, so it becomes solid black on nothing. */
  function thermalLogo(img, w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    let min = 255;
    let max = 0;
    const lum = (i) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] > 30) {
        const l = lum(i);
        if (l < min) min = l;
        if (l > max) max = l;
      }
    }
    const cut = min + (max - min) * 0.58;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 35 || lum(i) > cut) px[i + 3] = 0;
      else { px[i] = 0; px[i + 1] = 0; px[i + 2] = 0; px[i + 3] = 255; }
    }
    ctx.putImageData(data, 0, 0);
    return canvas;
  }

  /** `box`, when given, is the exact space for the logo, so a layout can make it as large as it has room for. */
  async function drawBrand(ctx, cx, top, scale, color, s, thermal, box) {
    const custom = s.logoType === 'custom_upload' && s.customLogoUrl;
    const img = await loadImage(custom ? s.customLogoUrl : 'assets/mymp-wordmark.png');
    const size = s.logoSize || 'large';
    if (img) {
      const small = scale < 0.8;
      let boxW;
      let boxH;
      if (box) {
        boxW = Math.round(box.w);
        boxH = Math.round(box.h);
      } else if (small) {
        const k = size === 'xlarge' ? 1.2 : size === 'large' ? 1.1 : 1;
        boxW = Math.round(140 * scale * k);
        boxH = Math.round(32 * scale * k);
      } else {
        boxW = Math.round((size === 'xlarge' ? 156 : size === 'large' ? 150 : 144) * scale);
        boxH = Math.round((size === 'xlarge' ? 54 : size === 'large' ? 52 : 50) * scale);
      }
      const fit = Math.min(boxW / Math.max(1, img.naturalWidth), boxH / Math.max(1, img.naturalHeight));
      const w = Math.round(img.naturalWidth * fit);
      const h = Math.round(img.naturalHeight * fit);
      const x = Math.round(cx - w / 2);
      const y = Math.round(top + Math.max(0, (boxH - h) / 2));
      if (thermal && s.cleanThermalLogo !== false) ctx.drawImage(thermalLogo(img, w, h), x, y, w, h);
      else ctx.drawImage(img, x, y, w, h);
      return;
    }
    // Fallback lettering if the logo file cannot load.
    const small = scale < 0.8;
    const big = Math.round((small ? 31 : 42) * scale);
    const tiny = Math.max(6, Math.round((small ? 8 : 11) * scale));
    ctx.save();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${big}px "Playball", cursive`;
    ctx.fillText((s.brandTitle || 'mymp').toLowerCase(), cx, top + (small ? 26 : 36) * scale, (small ? 190 : 208) * scale);
    ctx.font = `800 ${tiny}px ${FONT}`;
    ctx.letterSpacing = `${(small ? 1.8 : 2.8) * scale}px`;
    ctx.fillText((s.brandSubtitle || 'APPAREL').toUpperCase(), cx, top + (small ? 36 : 47) * scale, (small ? 170 : 200) * scale);
    ctx.restore();
  }

  function usableName(buyer, bare) {
    const name = buyer.platform === 'facebook' ? (buyer.displayName?.trim() || bare) : (buyer.displayName?.trim() || '');
    const lower = name.toLowerCase();
    return lower && lower !== 'buyer' && lower !== 'live viewer' ? name : '';
  }

  function canvasSize(paper, dpi) {
    const hi = dpi === 300;
    if (paper === '40x20') return hi ? [472, 236] : [320, 160];
    return hi ? [584, 354] : [384, 240];
  }

  /**
   * @param {object} buyer username, displayName, price, platform, timestamp
   * @param {object} s settings
   * @param {object} o paper, dpi, thermal (black and white for printing), date, guides
   */
  async function draw(buyer, s, { paper = '50x30', dpi = 203, thermal = false, date, guides = false } = {}) {
    const canvas = document.createElement('canvas');
    const [W, H] = canvasSize(paper, dpi);
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    await Promise.allSettled([
      document.fonts.load(`900 20px "Plus Jakarta Sans"`),
      document.fonts.load(`800 20px "Plus Jakarta Sans"`),
      document.fonts.load(`700 14px "Plus Jakarta Sans"`),
    ]);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    const target = qrTarget(s, buyer);
    const username = buyer.username || '@buyer';
    const bare = username.replace('@', '');
    const showHandle = buyer.platform === 'facebook' ? false : (buyer.platform !== 'tiktok' || isValidHandle(username));
    const stamp = formatDate(date || (thermal ? new Date() : new Date(buyer.timestamp || Date.now())), s.dateFormat);
    // ₱0 is a free item (ayuda, giveaway): the sticker says FREE, with no PF tag.
    const isFree = !(Number(buyer.price) > 0);
    const money = isFree ? 'FREE' : `${s.currencySymbol}${buyer.price}`;

    const rose = thermal ? '#000000' : '#C17C74';
    const brown = thermal ? '#000000' : '#5E2A17';
    const divider = thermal ? '#000000' : '#E5BBB4';
    const pillFill = thermal ? '#FFFFFF' : '#F7ECE8';
    const pillLine = thermal ? '#000000' : undefined;

    const dotScale = dpi === 300 ? 1.5 : 1;
    ctx.save();
    ctx.translate((Number(s.niimbotOffsetX) || 0) * dotScale, (s.niimbotOffsetY !== undefined ? Number(s.niimbotOffsetY) : 0) * dotScale);

    const name = usableName(buyer, bare);
    if (paper === '40x20') {
      // 40×20 mm is small, so every line is as large as its column allows. Each size
      // shrinks only when the text is too long to fit, down to a floor that still prints clearly.
      const k = W / 320;
      const left = 6 * k;
      const split = Math.round(198 * k);
      const cx = Math.round((left + split) / 2);
      const columnWidth = split - left - 6 * k;
      const qx = Math.round((split + W) / 2);
      const qrColumn = W - split - 8 * k;
      const fit = (text, weight, maxPx, minPx, maxWidth) => {
        let px = maxPx;
        for (; px > minPx; px -= 0.5) {
          ctx.font = `${weight} ${px * k}px ${FONT}`;
          if (ctx.measureText(text).width <= maxWidth) break;
        }
        ctx.font = `${weight} ${px * k}px ${FONT}`;
      };

      // The logo gets a bigger box than on other sizes, scaled by the Print Size setting.
      const logoScale = { normal: 0.9, large: 1, xlarge: 1.12 }[s.logoSize || 'large'] ?? 1;
      const logoHeight = 36 * k * logoScale;
      await drawBrand(ctx, cx, 1 * k, 0.62 * k, rose, s, thermal, { w: 150 * k * logoScale, h: logoHeight });
      const ruleY = 1 * k + logoHeight + 2 * k;
      ctx.strokeStyle = rose;
      ctx.lineWidth = Math.max(1, 0.8 * k);
      ctx.setLineDash([2.5 * k, 2.5 * k]);
      ctx.beginPath();
      ctx.moveTo(left + 4 * k, ruleY);
      ctx.lineTo(split - 8 * k, ruleY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'center';

      if (name) {
        ctx.fillStyle = brown;
        fit(name, 900, 19, 13, columnWidth);
        ctx.fillText(name, cx, ruleY + 20 * k, columnWidth);
        if (showHandle) {
          ctx.fillStyle = rose;
          fit(bare, 900, 17, 12, columnWidth);
          ctx.fillText(bare, cx, ruleY + 41 * k, columnWidth);
        }
      } else if (showHandle) {
        ctx.fillStyle = brown;
        fit(bare, 900, 21, 13, columnWidth);
        ctx.fillText(bare, cx, ruleY + 30 * k, columnWidth);
      }

      ctx.fillStyle = rose;
      const payTag = !isFree && buyer.pf ? 'PF' : ''; // No COD tag: only PF orders get a tag.
      const moneyLine = payTag ? `${payTag} ${money}` : money;
      fit(moneyLine, 900, 34, 24, columnWidth);
      ctx.fillText(moneyLine, cx, 120 * k, columnWidth);

      fit(stamp, 'bold', 12, 9, columnWidth - 16 * k);
      const dateWidth = ctx.measureText(stamp).width + 16 * k;
      const dx = Math.round(cx - dateWidth / 2);
      clock(ctx, dx + 5 * k, 140 * k, 5 * k, rose);
      ctx.fillStyle = brown;
      ctx.textAlign = 'left';
      ctx.fillText(stamp, dx + 14 * k, 144 * k);

      ctx.strokeStyle = divider;
      ctx.lineWidth = Math.max(1, k);
      ctx.beginPath();
      ctx.moveTo(split, 8 * k);
      ctx.lineTo(split, H - 8 * k);
      ctx.stroke();

      ctx.fillStyle = brown;
      ctx.textAlign = 'center';
      fit(s.hostHandle, 'bold', 12, 8, qrColumn);
      ctx.fillText(s.hostHandle, qx, 15 * k, qrColumn);
      const qr = await qrImage(target.url, Math.round(150 * k));
      if (qr) {
        const size = Math.round(96 * k);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(qr, qx - size / 2, Math.round(21 * k), size, size);
        ctx.imageSmoothingEnabled = true;
        const w = Math.round(100 * k);
        const h = Math.round(24 * k);
        const y = Math.round(123 * k);
        pill(ctx, qx - w / 2, y, w, h, h / 2, rose);
        ctx.fillStyle = '#FFFFFF';
        fit(target.label, 800, 14, 9, w - 12 * k);
        ctx.fillText(target.label, qx, y + h * 0.72);
      }
    } else {
      const k = W / 384;
      const split = Math.round(211 * k);
      const cx = Math.round(106 * k);
      const qx = Math.round(301 * k);
      await drawBrand(ctx, cx, 9 * k, k, rose, s, thermal);
      ctx.strokeStyle = rose;
      ctx.lineWidth = Math.max(1, 0.9 * k);
      ctx.setLineDash([3 * k, 3 * k]);
      ctx.beginPath();
      ctx.moveTo(6 * k, 84 * k);
      ctx.lineTo(split - 5 * k, 84 * k);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'center';
      if (name) {
        ctx.fillStyle = brown;
        ctx.font = `900 ${Math.round(22 * k)}px ${FONT}`;
        ctx.fillText(name, cx, 113 * k, split - 14 * k);
        if (showHandle) {
          const w = Math.min(Math.round(198 * k), split - 10 * k);
          const h = Math.round(39 * k);
          const y = Math.round(120 * k);
          pill(ctx, cx - w / 2, y, w, h, h / 2, pillFill, pillLine, Math.max(1, k));
          ctx.fillStyle = rose;
          ctx.font = `900 ${Math.round(27 * k)}px ${FONT}`;
          ctx.fillText(bare, cx, y + h * 0.72, w - 10 * k);
        }
      } else if (showHandle) {
        const w = Math.min(Math.round(190 * k), split - 14 * k);
        const h = Math.round(34 * k);
        const y = Math.round(82 * k);
        pill(ctx, cx - w / 2, y, w, h, Math.round(8 * k), pillFill, pillLine, Math.max(1, 1.2 * k));
        ctx.fillStyle = brown;
        ctx.font = `900 ${Math.round(22 * k)}px ${FONT}`;
        ctx.fillText(bare, cx, y + h * 0.72, w - 12 * k);
      }
      const py = Math.round(202 * k);
      ctx.fillStyle = rose;
      ctx.font = `900 ${Math.round(40 * k)}px ${FONT}`;
      const payTag50 = !isFree && buyer.pf ? 'PF' : ''; // No COD tag: only PF orders get a tag.
      // Price stays centred; a small outlined PF tag sits just left of it (PF orders only).
      ctx.textAlign = 'center';
      const priceW = ctx.measureText(money).width;
      let tagW = 0;
      let tagX = 0;
      let push = 0;
      if (payTag50) {
        ctx.font = `800 ${Math.round(14 * k)}px ${FONT}`;
        tagW = ctx.measureText(payTag50).width + 10 * k;
        tagX = cx - priceW / 2 - 6 * k - tagW;
        push = Math.max(0, 4 * k - tagX);
        tagX += push;
        ctx.font = `900 ${Math.round(40 * k)}px ${FONT}`;
      }
      ctx.fillStyle = rose;
      ctx.fillText(money, cx + push, py);
      if (payTag50) {
        const tagH = Math.round(20 * k);
        pill(ctx, tagX, py - 15 * k - tagH / 2, tagW, tagH, Math.round(5 * k), '#FFFFFF', rose, Math.max(1, 1.3 * k));
        ctx.fillStyle = rose;
        ctx.font = `800 ${Math.round(14 * k)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(payTag50, tagX + tagW / 2, py - 15 * k + 0.5 * k);
        ctx.textBaseline = 'alphabetic';
      }
      // Long months would otherwise run off the edge of the label and into the divider.
      // A short month ("Nov") leaves room for bigger, heavier digits, which thermal printers print clearly.
      const shortStamp = stamp.replace(/^([A-Za-z]{3})[A-Za-z]+/, '$1');
      let datePx = Math.round(17 * k);
      ctx.font = `900 ${datePx}px ${FONT}`;
      while (datePx > 10 && ctx.measureText(shortStamp).width + 16 * k > split - 10 * k) {
        datePx -= 1;
        ctx.font = `900 ${datePx}px ${FONT}`;
      }
      const dw = ctx.measureText(shortStamp).width + 14 * k;
      const dx = Math.round(cx - dw / 2);
      clock(ctx, dx + 4 * k, 222 * k, 8 * k, rose);
      ctx.fillStyle = thermal ? '#000' : brown;
      ctx.textAlign = 'left';
      ctx.fillText(shortStamp, dx + 16 * k, 229 * k);
      ctx.strokeStyle = divider;
      ctx.lineWidth = Math.max(1, 1.2 * k);
      ctx.beginPath();
      ctx.moveTo(split, 16 * k);
      ctx.lineTo(split, H - 8 * k);
      ctx.stroke();
      ctx.fillStyle = brown;
      ctx.textAlign = 'center';
      ctx.font = `900 ${Math.round(19 * k)}px ${FONT}`;
      ctx.fillText(s.hostHandle, qx, 50 * k, W - split - 12 * k);
      const qr = await qrImage(target.url, Math.round(160 * k));
      if (qr) {
        const size = Math.round(126 * k);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(qr, qx - size / 2, Math.round(64 * k), size, size);
        ctx.imageSmoothingEnabled = true;
        const h = Math.round(27 * k);
        const y = Math.round(201 * k);
        // A long label (such as "SCAN MINED ITEM") widens the pill up to the column, then the text shrinks to fit.
        let px = 18;
        ctx.font = `800 ${Math.round(px * k)}px ${FONT}`;
        const maxW = Math.round(W - split - 12 * k);
        const w = Math.max(Math.round(104 * k), Math.min(maxW, Math.round(ctx.measureText(target.label).width + 20 * k)));
        while (px > 8 && ctx.measureText(target.label).width > w - 12 * k) {
          px -= 1;
          ctx.font = `800 ${Math.round(px * k)}px ${FONT}`;
        }
        pill(ctx, qx - w / 2, y, w, h, h / 2, rose);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(target.label, qx, y + h * 0.7);
      }
    }
    ctx.restore();

    if (thermal) {
      const image = ctx.getImageData(0, 0, W, H);
      const px = image.data;
      for (let i = 0; i < px.length; i += 4) {
        const value = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114 < 140 ? 0 : 255;
        px[i] = value; px[i + 1] = value; px[i + 2] = value; px[i + 3] = 255;
      }
      // Lighter label: each pair of rows is the same, so the printer receives about half the data.
      if (s.fastLabel) {
        const rowBytes = W * 4;
        for (let y = 1; y < H; y += 2) px.copyWithin(y * rowBytes, (y - 1) * rowBytes, y * rowBytes);
      }
      ctx.putImageData(image, 0, 0);
    }

    if (guides) {
      const m = Math.round(W * 0.02);
      ctx.save();
      ctx.strokeStyle = '#0891b2';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(m, m, W - m * 2, H - m * 2);
      ctx.restore();
    }
    return canvas;
  }

  return {
    draw, parseComment, priceFrom, nameFromHandle, isValidHandle, isMineComment, priceTag, MINE_STRICT, qrTarget, formatDate,
  };
})();
