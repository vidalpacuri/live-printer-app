'use strict';
// Phone / tablet / iPad app: does the laptop server's work inside the page, so no laptop is needed.
// Only active in the phone build (window.PHONE_APP is set there); on the laptop it does nothing.
//  - /api/... requests are answered here. The Google Sheet routes are server.js's own code: the phone
//    build copies that part of server.js into server-routes.js (window.PHONE_SERVER), so they never drift.
//  - The page's link to the laptop app (/ws) is replaced by direct links to TikTok (through Euler
//    Stream) and to Facebook (Graph API).
// This file is the same in both copies of the app (C:\TikTok Live Printer and the Sale Version).
(() => {
  if (!window.PHONE_APP) return;

  const realFetch = window.fetch.bind(window);
  const RealWebSocket = window.WebSocket;
  const OPTIONS = window.PHONE_OPTIONS || {}; // { license, waitForLive, seller: { supportContact, feedbackUrl, version } }
  const SELLER = OPTIONS.seller || { supportContact: '', feedbackUrl: '', version: '' };
  const SCRIPT_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  const J = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  if (!AbortSignal.timeout) AbortSignal.timeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(new DOMException('Timed out', 'TimeoutError')), ms); return c.signal; };

  /* ---------- server.js's routes, run in the page ---------- */

  const routes = {};
  const PORT = 3000;
  const register = (method) => (pathname, ...handlers) => { routes[`${method} ${pathname}`] = handlers.at(-1); };
  const app = { get: register('GET'), post: register('POST'), use() {} };
  const express = { json: () => null, raw: () => null, static: () => null };

  /** Runs an Express-style handler and turns its answer into a Response. */
  function runRoute(handler, url, body) {
    return new Promise((resolve, reject) => {
      let status = 200;
      const res = {
        status(code) { status = code; return res; },
        json(data) { resolve(J(data, status)); return res; },
        end() { resolve(new Response(null, { status })); return res; },
        send(data) { resolve(new Response(data, { status })); return res; },
        type() { return res; },
        set() { return res; },
      };
      const req = {
        query: Object.fromEntries(url.searchParams),
        body,
        // The routes only accept requests from the app's own page.
        get: (name) => (String(name).toLowerCase() === 'origin' ? `http://localhost:${PORT}` : ''),
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  }

  let server = {};
  if (typeof window.PHONE_SERVER === 'function') {
    // The phone has no sales-history file (it holds buyers' names, so it is never put online).
    const empty = { year: 0, header: [], tabs: {} };
    server = window.PHONE_SERVER({
      app, express, PORT, HOST: '127.0.0.1', fetch: realFetch,
      HISTORY_ID: 'sales-history-not-on-phone', historyBook: () => empty, historyTab: () => null, historyTabNames: () => [], historyMonth: () => '',
    }) || {};
  }

  /* ---------- license (Sale Version: same keys as the laptop app, checked on the phone) ---------- */

  const LICENSE_SPKI = 'MCowBQYDK2VwAyEAW9/X0D4hjoyHI2BvTSsIYsoOjxjB6Q09Hp0FAm/NoXU=';
  const LICENSE_STORE = 'livepin_phone_license';
  const b64urlBytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)), (c) => c.charCodeAt(0));

  async function readLicenseKey(key) {
    const parts = String(key ?? '').trim().replace(/\s+/g, '').split('.');
    if (parts.length !== 3 || parts[0] !== 'LP1') return null;
    try {
      const pub = await crypto.subtle.importKey('spki', b64urlBytes(LICENSE_SPKI.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')), { name: 'Ed25519' }, false, ['verify']);
      const ok = await crypto.subtle.verify({ name: 'Ed25519' }, pub, b64urlBytes(parts[2]), new TextEncoder().encode(parts[1]));
      if (!ok) return null;
      const data = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1])));
      return { id: String(data.id), name: String(data.n), issued: String(data.t), updatesUntil: String(data.u) };
    } catch (err) {
      if (err?.name === 'NotSupportedError') throw new Error('This browser is too old to check the license. Update Chrome or Safari, then try again.');
      return null;
    }
  }

  let license = null;
  const licenseReady = OPTIONS.license ? (async () => {
    try {
      const key = JSON.parse(localStorage.getItem(LICENSE_STORE) || 'null')?.key;
      const found = key && await readLicenseKey(key);
      license = found ? { ...found, key } : null;
    } catch { license = null; }
  })() : Promise.resolve();
  const publicLicense = () => (license ? { active: true, id: license.id, name: license.name, updatesUntil: license.updatesUntil } : { active: false });

  if (OPTIONS.license) {
    routes['GET /api/license'] = async (req, res) => { await licenseReady; res.json(publicLicense()); };
    routes['POST /api/license'] = async (req, res) => {
      await licenseReady;
      const key = String(req.body?.key ?? '').trim().replace(/\s+/g, '');
      let found;
      try { found = await readLicenseKey(key); } catch (err) { return res.json({ ...publicLicense(), error: err.message }); }
      if (!found) return res.json({ ...publicLicense(), error: 'That license key is not valid. Copy the whole key, starting with LP1.' });
      try { localStorage.setItem(LICENSE_STORE, JSON.stringify({ key, activated: new Date().toISOString() })); } catch { /* kept for this visit */ }
      license = { ...found, key };
      return res.json(publicLicense());
    };
    routes['GET /api/seller'] = (req, res) => res.json({
      supportContact: String(SELLER.supportContact || ''), feedback: SCRIPT_URL.test(String(SELLER.feedbackUrl || '').trim()), version: SELLER.version || '',
    });
    routes['POST /api/feedback'] = async (req, res) => {
      if (!SCRIPT_URL.test(String(SELLER.feedbackUrl || '').trim())) return res.json({ ok: false, error: 'not_set' });
      await licenseReady;
      const b = req.body ?? {};
      try {
        const response = await realFetch(String(SELLER.feedbackUrl).trim(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            stars: Number(b.stars) || 0,
            liked: String(b.liked ?? '').slice(0, 2000),
            problems: String(b.problems ?? '').slice(0, 2000),
            ideas: String(b.ideas ?? '').slice(0, 2000),
            contact: String(b.contact ?? '').slice(0, 200),
            printer: String(b.printer ?? '').slice(0, 30),
            labels: Number(b.labels) || 0,
            shop: license?.name ?? '',
            licenseId: license?.id ?? '',
            version: SELLER.version || '',
            os: `phone ${navigator.userAgent.match(/Android|iPhone|iPad|Macintosh|Windows/)?.[0] || ''}`.trim(),
          }),
          signal: AbortSignal.timeout(20000),
        });
        const result = JSON.parse(await response.text());
        return res.json(result.ok ? { ok: true } : { ok: false, error: result.error || 'Google did not accept it.' });
      } catch {
        return res.json({ ok: false, error: 'Could not reach Google. Check the internet connection and try again.' });
      }
    };
  }

  // Windows printing and the laptop's files live on the laptop only.
  routes['GET /api/printers'] = (req, res) => res.json({ printers: [] });
  for (const p of ['printer-default', 'printer-paper', 'printer-status', 'live-log']) {
    routes[`GET /api/${p}`] = (req, res) => res.status(404).json({ error: 'Not available on the phone app.' });
  }

  window.fetch = async (input, init = {}) => {
    const raw = typeof input === 'string' ? input : input?.url ?? String(input);
    const url = new URL(raw, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    const method = String(init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    const handler = routes[`${method} ${url.pathname}`];
    if (!handler) return J({ ok: false, error: 'This part of the app only works on the laptop.' }, 404);
    let body = null;
    if (typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = null; } }
    try {
      return await runRoute(handler, url, body);
    } catch (err) {
      console.error(err);
      return J({ ok: false, error: err?.message || 'Something went wrong.' }, 500);
    }
  };

  /* ---------- the page's link ---------- */

  let page = null;
  const send = (message) => page?.deliver(message);

  /* ---------- TikTok LIVE, straight from the phone through Euler Stream ---------- */

  const EULER_WS_URL = 'wss://ws.eulerstream.com';
  const MAX_RETRIES = 10;
  const LIVE_CHECK_MS = 60000; // Each look uses one Euler Stream connection, so not too often.
  const CLOSE = { STREAM_END: 4005, NO_MESSAGES: 4006, INVALID_OPTIONS: 4400, INVALID_AUTH: 4401, NO_PERMISSION: 4403, NOT_LIVE: 4404, TOO_MANY: 4429 };
  const tiktok = { connection: null, username: null, wanted: false, retries: 0, timer: null, apiKey: '', status: { platform: 'tiktok', state: 'disconnected' } };

  function setTikTok(state, error = null) {
    tiktok.status = { platform: 'tiktok', state, username: tiktok.username, error };
    send({ type: 'status', ...tiktok.status });
  }

  function normalizeUsername(input) {
    const text = String(input ?? '').trim();
    const fromUrl = text.match(/tiktok\.com\/@([^/?#\s]+)/i);
    return (fromUrl ? fromUrl[1] : text).replace(/^@+/, '');
  }

  function describeClose(code, reason) {
    switch (code) {
      case CLOSE.STREAM_END: return { text: 'The live has ended.', retry: false, ended: true };
      case CLOSE.NOT_LIVE: return { text: `@${tiktok.username} is not live right now.`, retry: false, notLive: true };
      case CLOSE.INVALID_AUTH:
      case CLOSE.NO_PERMISSION:
        return { text: 'The Euler Stream API key was not accepted. Check it in Settings → Live Connection.', retry: false };
      case CLOSE.INVALID_OPTIONS: return { text: `Could not connect to @${tiktok.username}. Check the username.`, retry: false };
      case CLOSE.TOO_MANY: return { text: 'Too many TikTok connections at once on this Euler Stream key. Wait a minute, then try again.', retry: false };
      default: return { text: reason || 'Connection dropped. Check the phone\'s internet.', retry: true };
    }
  }

  function closeTikTok() {
    clearTimeout(tiktok.timer);
    const old = tiktok.connection;
    tiktok.connection = null;
    if (old) {
      old.onmessage = null; old.onclose = null; old.onerror = null;
      try { old.close(1000); } catch { /* already closed */ }
    }
  }

  /** Auto connect (laptop app's way): keeps looking until the seller goes live. */
  function waitForLive(problem = null) {
    closeTikTok();
    tiktok.retries = 0;
    setTikTok('waiting', problem);
    tiktok.timer = setTimeout(openTikTok, LIVE_CHECK_MS);
  }

  function retryTikTok(reason) {
    if (!tiktok.wanted) return;
    if (++tiktok.retries > MAX_RETRIES) {
      if (OPTIONS.waitForLive) { waitForLive(); return; }
      tiktok.wanted = false;
      setTikTok('disconnected', `Gave up reconnecting. ${reason}`);
      return;
    }
    setTikTok('connecting', `Reconnecting, attempt ${tiktok.retries} of ${MAX_RETRIES}. ${reason}`);
    tiktok.timer = setTimeout(openTikTok, Math.min(5000 * 2 ** (tiktok.retries - 1), 60000));
  }

  function tiktokUser(user) {
    const handle = user?.uniqueId || user?.displayId;
    const id = user?.userId || user?.id;
    return { username: handle ? `@${handle}` : '', displayName: user?.nickname ?? '', platformUserId: id ? String(id) : undefined };
  }
  const commentText = (data) => data?.comment || data?.content || '';
  const eventKind = (type) => String(type ?? '').replace(/^Webcast/i, '').replace(/Message$/i, '').toLowerCase();
  const isStreamEnd = (data) => [3, '3', 'STREAM_ENDED', 'CONTROL_ACTION_STREAM_ENDED'].includes(data?.action);

  function handleTikTokEvent(type, data) {
    const kind = eventKind(type);
    if (kind === 'chat') {
      const message = commentText(data);
      if (!message) return;
      send({ type: 'chat', platform: 'tiktok', id: data.common?.msgId ? String(data.common.msgId) : newId(), ...tiktokUser(data.user), message });
    } else if (kind === 'roompin') {
      const chat = data.chatMessage;
      const message = commentText(chat);
      if (!message || Number(data.action) === 2) return;
      send({
        type: 'pin', platform: 'tiktok', id: String(data.pinId || chat.common?.msgId || newId()),
        msgId: chat.common?.msgId ? String(chat.common.msgId) : '', ...tiktokUser(chat.user), message,
      });
    } else if (kind === 'member' && data?.user) {
      send({ type: 'join', platform: 'tiktok', id: newId(), ...tiktokUser(data.user) });
    } else if (kind === 'control' && isStreamEnd(data)) {
      if (OPTIONS.waitForLive && tiktok.wanted) { waitForLive(); return; }
      tiktok.wanted = false;
      closeTikTok();
      setTikTok('disconnected', 'The live has ended.');
    }
  }

  function openTikTok() {
    closeTikTok();
    if (!tiktok.wanted) return;
    if (!tiktok.apiKey) {
      tiktok.wanted = false;
      setTikTok('disconnected', 'On the phone app, TikTok needs a free Euler Stream API key: get one at eulerstream.com, then paste it in Settings → Live Connection.');
      return;
    }
    const params = new URLSearchParams({ uniqueId: tiktok.username, apiKey: tiktok.apiKey, 'features.rawMessages': 'false', 'features.bundleEvents': 'true' });
    const conn = new RealWebSocket(`${EULER_WS_URL}?${params}`);
    tiktok.connection = conn;
    const isCurrent = () => tiktok.connection === conn;
    let gotMessage = false;
    const firstAttempt = tiktok.retries === 0;
    if (firstAttempt && tiktok.status.state !== 'waiting') setTikTok('connecting');

    conn.onmessage = ({ data: raw }) => {
      if (!isCurrent() || typeof raw !== 'string') return;
      let frame;
      try { frame = JSON.parse(raw); } catch { return; }
      if (!gotMessage) {
        gotMessage = true;
        tiktok.retries = 0;
        setTikTok('connected');
      }
      const events = Array.isArray(frame?.messages) ? frame.messages : [frame];
      for (const event of events) {
        if (!isCurrent()) return;
        const type = event?.type ?? event?.method;
        const data = event?.data ?? event?.message ?? event;
        if (type && data) handleTikTokEvent(type, data);
      }
    };
    conn.onclose = ({ code, reason }) => {
      if (!isCurrent()) return;
      tiktok.connection = null;
      // A browser hides the answer of a refused connection (code 1006), so a first failure is explained here.
      const described = code === 1006 && !gotMessage && firstAttempt
        ? { text: `Could not connect to @${tiktok.username}. Check the phone's internet, the username and the Euler Stream key.`, retry: false }
        : describeClose(code, reason);
      if (OPTIONS.waitForLive && tiktok.wanted && (described.notLive || described.ended)) {
        waitForLive(described.notLive ? null : 'The live has ended. Waiting for the next one.');
      } else if (!described.retry || (firstAttempt && !gotMessage)) {
        tiktok.wanted = false;
        setTikTok('disconnected', described.text);
      } else {
        retryTikTok(described.text);
      }
    };
  }

  /* ---------- Facebook LIVE (a Page's live, through the Graph API) ---------- */

  const FB_POLL_MS = 3000;
  const facebook = { videoId: '', token: '', timer: null, attempt: 0, seen: new Set(), baseline: false, status: { platform: 'facebook', state: 'disconnected' } };

  function setFacebook(state, error = null) {
    facebook.status = { platform: 'facebook', state, username: facebook.videoId, error };
    send({ type: 'status', ...facebook.status });
  }

  async function pollFacebook() {
    const url = new URL(`https://graph.facebook.com/v21.0/${encodeURIComponent(facebook.videoId)}/comments`);
    url.searchParams.set('fields', 'id,message,from{id,name}');
    url.searchParams.set('order', 'reverse_chronological');
    url.searchParams.set('live_filter', 'no_filter');
    url.searchParams.set('limit', '50');
    url.searchParams.set('access_token', facebook.token);
    try {
      const response = await realFetch(url);
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message || `Facebook error ${response.status}`);
      if (!facebook.timer) return;
      const fresh = (body.data ?? []).filter((c) => !facebook.seen.has(c.id)).reverse();
      for (const comment of fresh) {
        facebook.seen.add(comment.id);
        if (!facebook.baseline || !comment.message) continue;
        send({
          type: 'chat', platform: 'facebook', id: comment.id,
          username: comment.from?.name || 'Facebook Buyer', displayName: comment.from?.name || 'Facebook Buyer',
          platformUserId: comment.from?.id, message: comment.message,
        });
      }
      if (!facebook.baseline) {
        facebook.baseline = true;
        setFacebook('connected');
      }
      facebook.timer = setTimeout(pollFacebook, FB_POLL_MS);
    } catch (err) {
      stopFacebook();
      setFacebook('disconnected', err.message);
    }
  }

  function stopFacebook() {
    clearTimeout(facebook.timer);
    facebook.timer = null;
    facebook.attempt += 1;
  }

  async function connectFacebook(videoId, token) {
    facebook.token = token;
    facebook.videoId = videoId;
    if (!token) return setFacebook('disconnected', 'Connect Facebook in Settings → Live Connection first.');
    const attempt = facebook.attempt;
    setFacebook('connecting');
    if (!videoId) {
      if (!server.findFacebookLive) return setFacebook('disconnected', 'Type the live video ID in Settings → Live Connection.');
      try {
        const found = await server.findFacebookLive(token);
        if (attempt !== facebook.attempt) return undefined;
        facebook.videoId = found;
      } catch (err) {
        if (attempt !== facebook.attempt) return undefined;
        return setFacebook('disconnected', err.name === 'TimeoutError' ? 'Facebook did not answer. Check the internet connection.' : err.message);
      }
    }
    facebook.seen = new Set();
    facebook.baseline = false;
    facebook.timer = setTimeout(pollFacebook, 0);
    return undefined;
  }

  // A phone that sleeps or loses signal drops the links; reconnect as soon as it is back.
  const wakeUp = () => {
    if (document.visibilityState !== 'visible') return;
    if (tiktok.wanted && !tiktok.connection && tiktok.status.state !== 'connecting') {
      clearTimeout(tiktok.timer);
      tiktok.retries = 0;
      openTikTok();
    }
  };
  window.addEventListener('online', wakeUp);
  document.addEventListener('visibilitychange', wakeUp);

  async function fromPage(message) {
    switch (message?.type) {
      case 'connect':
        tiktok.username = normalizeUsername(message.username);
        tiktok.apiKey = String(message.apiKey ?? '').trim();
        if (!tiktok.username) return setTikTok('disconnected', 'Enter a TikTok username.');
        await licenseReady;
        if (OPTIONS.license && !license) return setTikTok('disconnected', 'Activate your license in Settings → License to connect to a live. Demo mode works without one.');
        tiktok.wanted = true;
        tiktok.retries = 0;
        openTikTok();
        break;
      case 'disconnect':
        tiktok.wanted = false;
        closeTikTok();
        setTikTok('disconnected');
        break;
      case 'fbConnect':
        stopFacebook();
        connectFacebook(String(message.videoId ?? '').trim(), String(message.token ?? '').trim());
        break;
      case 'fbDisconnect':
        stopFacebook();
        setFacebook('disconnected');
        break;
      default:
    }
    return undefined;
  }

  /** Stands in for the page's link to the laptop app. */
  class PhoneLink extends EventTarget {
    constructor() {
      super();
      this.readyState = 0;
      this.onmessage = null; this.onopen = null; this.onclose = null; this.onerror = null;
      page = this;
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.(new Event('open'));
        this.deliver({ type: 'status', ...tiktok.status });
        this.deliver({ type: 'status', ...facebook.status });
      }, 0);
    }
    deliver(message) {
      if (this.readyState !== 1) return;
      const event = new MessageEvent('message', { data: JSON.stringify(message) });
      this.onmessage?.(event);
      this.dispatchEvent(event);
    }
    send(text) {
      let message;
      try { message = JSON.parse(text); } catch { return; }
      fromPage(message);
    }
    close() { this.readyState = 3; }
  }

  function PhoneWebSocket(url, protocols) {
    const target = new URL(url, location.href);
    if (target.host === location.host && target.pathname === '/ws') return new PhoneLink();
    return new RealWebSocket(url, protocols);
  }
  for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) PhoneWebSocket[k] = RealWebSocket[k];
  PhoneWebSocket.prototype = RealWebSocket.prototype;
  window.WebSocket = PhoneWebSocket;

  document.documentElement.classList.add('phoneApp');
})();
