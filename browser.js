'use strict';

// Browser automation is implemented with the Chrome DevTools Protocol so Scold
// does not need a large browser-driver dependency. It controls a dedicated,
// persistent Chrome/Edge profile over loopback only.
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { BrowserSessions } = require('./browser-sessions');
let ipcMain;
try { ({ ipcMain } = require('electron')); } catch { ipcMain = null; }

const MAX_PAGE_TEXT = 10000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SENSITIVE_LABEL = /\b(send|submit|purchase|buy|checkout|pay|delete|remove|confirm|publish|post|book|place order|transfer|save changes|apply changes)\b/i;

// Raised only before any input reaches the page, so the task runner can tell a
// rejected action from one that may have partially completed.
const NOT_RUN = ' No action was run.';
const notRun = message => new Error(String(message).replace(/\s+$/, '') + NOT_RUN);

function validateWebUrl(value) {
  let url;
  try { url = new URL(String(value || '').trim()); }
  catch { throw new Error('Enter a complete web address beginning with https:// or http://.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Only ordinary HTTP and HTTPS web addresses are allowed.');
  }
  return url.toString();
}

function browserCandidates(browser, env = process.env, platform = process.platform) {
  if (platform === 'darwin' || platform === 'linux') {
    const mac = app => '/Applications/' + app + '.app/Contents/MacOS/' + app;
    const chrome = platform === 'darwin' ? [mac('Google Chrome'), mac('Chromium')]
      : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/opt/google/chrome/chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'];
    const edge = platform === 'darwin' ? [mac('Microsoft Edge')] : ['/usr/bin/microsoft-edge-stable', '/usr/bin/microsoft-edge', '/opt/microsoft/msedge/msedge'];
    return browser === 'edge' ? [...edge, ...chrome] : [...chrome, ...edge];
  }
  const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
  const chrome = roots.flatMap(root => [
    path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(root, 'Chromium', 'Application', 'chrome.exe')
  ]);
  const edge = roots.flatMap(root => [
    path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ]);
  return browser === 'edge' ? [...edge, ...chrome] : [...chrome, ...edge];
}

async function resolveBrowserExecutable(browser, exists = fs.access) {
  for (const candidate of browserCandidates(browser)) {
    try { await exists(candidate); return candidate; } catch {}
  }
  throw new Error('Chrome or Edge was not found. Install one of them, then try again.');
}

async function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

class CdpConnection {
  constructor(url, WebSocketImpl = globalThis.WebSocket) {
    if (typeof WebSocketImpl !== 'function') {
      throw new Error('This Node runtime does not provide WebSocket support. Use the bundled Node 22 runtime.');
    }
    this.url = url;
    this.WebSocketImpl = WebSocketImpl;
    this.socket = null;
    this.sequence = 0;
    this.pending = new Map();
    this.events = new Set();
  }

  async connect() {
    this.socket = new this.WebSocketImpl(this.url);
    await new Promise((resolve, reject) => {
      const onOpen = () => { cleanup(); resolve(); };
      const onError = () => { cleanup(); reject(new Error('Could not connect to the local browser debugging endpoint.')); };
      const cleanup = () => {
        this.socket.removeEventListener('open', onOpen);
        this.socket.removeEventListener('error', onError);
      };
      this.socket.addEventListener('open', onOpen, { once: true });
      this.socket.addEventListener('error', onError, { once: true });
    });
    this.socket.addEventListener('message', event => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (!message.id) { for (const listener of this.events) listener(message); return; }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message || 'Browser command failed.'));
      else pending.resolve(message.result || {});
    });
    this.socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('The controlled browser connection was closed.'));
      }
      this.pending.clear();
    });
    return this;
  }

  send(method, params = {}, sessionId = null) {
    if (!this.socket || this.socket.readyState !== 1) {
      return Promise.reject(new Error('The controlled browser is not connected. Start it again.'));
    }
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('The browser did not respond to ' + method + ' in time.'));
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      const message = { id, method, params };
      if (sessionId) message.sessionId = sessionId;
      this.socket.send(JSON.stringify(message));
    });
  }

  close() {
    try { this.socket?.close(); } catch {}
    this.socket = null;
  }
  onEvent(listener) { this.events.add(listener); return () => this.events.delete(listener); }
}

function normalizeKey(value) {
  const key = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
  const map = {
    enter: ['Enter', 'Enter', 13], return: ['Enter', 'Enter', 13],
    escape: ['Escape', 'Escape', 27], esc: ['Escape', 'Escape', 27],
    tab: ['Tab', 'Tab', 9], space: [' ', 'Space', 32],
    up: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40],
    left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39],
    backspace: ['Backspace', 'Backspace', 8], delete: ['Delete', 'Delete', 46],
    home: ['Home', 'Home', 36], end: ['End', 'End', 35],
    f5: ['F5', 'F5', 116], f6: ['F6', 'F6', 117]
  };
  const parts = key.split('+');
  const token = parts.pop();
  const base = map[token] ||
    (/^[a-z]$/.test(token) ? [token.toUpperCase(), 'Key' + token.toUpperCase(), token.toUpperCase().charCodeAt(0)] :
      (/^\d$/.test(token) ? [token, 'Digit' + token, Number(token) + 48] : null));
  if (!base || parts.some(part => !['ctrl', 'control', 'shift', 'alt', 'meta', 'cmd'].includes(part))) {
    throw new Error('Unsupported browser key. Try Ctrl+L, Ctrl+T, Ctrl+W, Enter, Escape or Tab.');
  }
  let modifiers = 0;
  if (parts.some(part => part === 'ctrl' || part === 'control')) modifiers |= 2;
  if (parts.includes('shift')) modifiers |= 8;
  if (parts.includes('alt')) modifiers |= 1;
  if (parts.some(part => part === 'meta' || part === 'cmd')) modifiers |= 4;
  return { key: base[0], code: base[1], windowsVirtualKeyCode: base[2], modifiers };
}

function scoreYouTubeResult(query, title, channel) {
  const tokens = String(query || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(token => token.length > 2);
  if (!tokens.length) return 0;
  const haystack = (String(title || '') + ' ' + String(channel || '')).toLowerCase();
  return tokens.filter(token => haystack.includes(token)).length / tokens.length;
}

function normalizeYouTubeCandidates(value) {
  // Page evaluation can return an unexpected by-value shape while YouTube is
  // hydrating or replacing its search results. Treat it as no results instead
  // of allowing a page value to crash the whole task.
  if (!Array.isArray(value)) return [];
  return value.filter(item => item && typeof item === 'object' && !Array.isArray(item));
}

// Runs inside the managed page. Field values are deliberately never recorded.
function installDemoRecorder() {
  if (window.__scoldDemoHandlers) return;
  const emit = item => { if (window.scoldDemo) window.scoldDemo(JSON.stringify(item)); };
  const selectorFor = el => {
    if (el.id) return '#' + CSS.escape(el.id);
    if (el.name) return el.tagName.toLowerCase() + '[name="' + CSS.escape(el.name) + '"]';
    const parts = [];
    for (let node = el; node && node !== document.body && parts.length < 6; node = node.parentElement) {
      const siblings = [...(node.parentElement?.children || [])].filter(n => n.tagName === node.tagName);
      parts.unshift(node.tagName.toLowerCase() + ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')');
    }
    return parts.length ? 'body > ' + parts.join(' > ') : '';
  };
  const click = event => {
    const el = event.target.closest('button,a,[role=button]');
    if (!el) return;
    const text = (el.innerText || el.getAttribute('aria-label') || el.title || '').trim().slice(0, 120);
    if (text) emit({ type: 'click', text, selector: selectorFor(el) });
  };
  const change = event => {
    const el = event.target;
    if (!el.matches('input:not([type]),input[type=text],input[type=search],textarea')) return;
    const description = [el.type, el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute('aria-label')].join(' ');
    if (/password|passwd|cc-|card|cvv|cvc|security.?code|one.?time.?code|otp|bank.?account|iban/i.test(description)) return;
    const selector = selectorFor(el);
    const label = (el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.placeholder || el.name || 'Text field').trim().slice(0, 120);
    if (selector) emit({ type: 'field', selector, label });
  };
  document.addEventListener('click', click, true);
  document.addEventListener('change', change, true);
  window.__scoldDemoHandlers = { click, change };
}

// Runs inside the managed page. Reads, inspection and actions share one matcher so
// the control the model saw, the one reviewed and the one clicked are the same.
function pageTools() {
  const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length)) &&
    getComputedStyle(el).visibility !== 'hidden';
  const clean = (value, max) => String(value || '').trim().replace(/\s+/g, ' ').slice(0, max);
  const FIELD = 'input:not([type=hidden]),textarea,select,[contenteditable=""],[contenteditable=true],[role=textbox],[role=combobox]';
  const CLICK = 'a[href],button,summary,label,input[type=checkbox],input[type=radio],input[type=submit],input[type=button],input[type=reset],input[type=image],' +
    '[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=option],[role=checkbox],[role=radio],[role=switch]';
  const textOf = el => clean(el.innerText || el.getAttribute('aria-label') || el.title ||
    (/^(submit|button|reset)$/.test(el.type || '') ? el.value : '') || el.getAttribute('alt') || '', 160);
  const byIds = ids => clean(String(ids || '').split(/\s+/).map(id => (id && document.getElementById(id)?.innerText) || '').join(' '), 160);
  const fieldLabel = el => clean(el.getAttribute('aria-label') || byIds(el.getAttribute('aria-labelledby')) ||
    [...(el.labels || [])].map(label => label.innerText).join(' ') || el.getAttribute('placeholder') || el.title || el.name || el.id, 160);
  const labelOf = el => /^(checkbox|radio)$/.test(el.type || '') ? fieldLabel(el) : textOf(el);
  const sensitive = el => el.type === 'password' || /password|passwd|cc-|card|cvv|cvc|csc|security.?code|one.?time.?code|otp|bank.?account|routing.?number|iban/i
    .test([el.type, el.name, el.autocomplete, el.id, el.placeholder, fieldLabel(el)].join(' '));
  const isButton = el => el.tagName === 'BUTTON' || /^(submit|button|reset|image|checkbox|radio|file)$/.test(el.type || '');
  // Prefer an exact name, then a prefix, then a partial match, so "Sign in" never
  // resolves to "Sign in with Google" when both are present.
  const best = (nodes, name, wanted) => {
    const target = clean(wanted, 200).toLowerCase();
    if (!target) return null;
    const rows = nodes.map(el => ({ el, label: name(el).toLowerCase() })).filter(row => row.label);
    return (rows.find(row => row.label === target) || rows.find(row => row.label.startsWith(target)) ||
      rows.find(row => row.label.includes(target)))?.el || null;
  };
  const clickables = () => [...document.querySelectorAll(CLICK)].filter(visible);
  const links = () => [...document.querySelectorAll('a[href]')].filter(visible).filter(a => /^https?:/i.test(a.href) && textOf(a));
  const fields = () => [...document.querySelectorAll(FIELD)].filter(visible).filter(el => !isButton(el));
  const query = selector => { try { return [...document.querySelectorAll(selector)]; } catch { return []; } };
  const findClick = ({ text, index, selector }) => {
    if (selector) {
      const nodes = query(selector).filter(visible);
      return text ? best(nodes, labelOf, text) : nodes[0] || null;
    }
    if (index >= 0) return links()[index] || null;
    // A label mirrors the control it names. Use it only when nothing else matches.
    const nodes = clickables(), direct = nodes.filter(el => el.tagName !== 'LABEL');
    const wanted = clean(text, 200).toLowerCase();
    return direct.find(el => labelOf(el).toLowerCase() === wanted) || best(direct, labelOf, text) || best(nodes, labelOf, text);
  };
  const findField = ({ selector, label }) => selector ? query(selector)[0] || null
    : label ? best(fields(), fieldLabel, label) : document.activeElement;
  const isField = el => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !isButton(el) || el.isContentEditable);
  const valueOf = el => el.isContentEditable ? el.innerText : el.value;
  // Values are reported as filled/empty only: page contents may be private.
  const describeField = el => ({ label: fieldLabel(el), type: el.tagName === 'SELECT' ? 'select' : el.type || 'text',
    ...(el.tagName === 'SELECT' ? { selected: clean(el.selectedOptions?.[0]?.text, 80), options: [...el.options].slice(0, 15).map(o => clean(o.text, 60)) }
      : { filled: !!String(valueOf(el) || '').trim() }),
    ...(el.disabled || el.readOnly ? { disabled: true } : {}), ...(sensitive(el) ? { blocked: true } : {}) });
  // Changes in this fingerprint are how an action proves that it had an effect.
  const state = () => {
    const parts = [location.href, document.title, document.body?.innerText || '', Math.round(scrollY),
      [...document.querySelectorAll('input,select,textarea')].slice(0, 200).map(el => (el.checked ? 1 : 0) + ':' + String(el.value || '').length +
        ':' + (el.selectedIndex ?? '')).join(','), [...document.querySelectorAll('*')].indexOf(document.activeElement),
      [...document.querySelectorAll('[aria-expanded],[aria-selected],[aria-checked],[aria-pressed]')].slice(0, 200)
        .map(el => ['expanded', 'selected', 'checked', 'pressed'].map(name => el.getAttribute('aria-' + name)).join('')).join(',')].join('|');
    let hash = 5381;
    for (let i = 0; i < parts.length; i++) hash = Math.imul(hash, 33) ^ parts.charCodeAt(i);
    return parts.length + ':' + (hash >>> 0).toString(16);
  };
  return { visible, clean, textOf, labelOf, fieldLabel, sensitive, clickables, links, fields, findClick, findField, isField, valueOf, describeField, state };
}
const PAGE_TOOLS = '(' + pageTools.toString() + ')()';

class BrowserController {
  constructor(options = {}) {
    this.userDataPath = options.userDataPath || path.join(process.cwd(), '.scold-data');
    this.spawnImpl = options.spawnImpl || spawn;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.WebSocketImpl = options.WebSocketImpl || globalThis.WebSocket;
    this.connection = null;
    this.sessionId = null;
    this.targetId = null;
    this.process = null;
    this.port = null;
    this.browserName = 'chrome';
    this.background = options.background === true;
    this.executable = options.executable || null;
    this.selectMediaResult = options.selectMediaResult;
    this.lastProbe = 0;
    this.pageCache = null;
    this.dialogs = [];
    this.popups = [];
  }

  // An unanswered alert, confirm or prompt freezes every later page command.
  // Alerts are acknowledged; questions are declined and reported to the task.
  watchPage(connection) {
    connection.onEvent(message => {
      if (message.method === 'Page.javascriptDialogOpening') {
        const { type = 'alert', message: text = '' } = message.params || {};
        const accept = type === 'alert' || type === 'beforeunload';
        this.dialogs.push({ type, message: String(text).slice(0, 500), response: accept ? 'accepted' : 'dismissed' });
        this.dialogs = this.dialogs.slice(-5);
        connection.send('Page.handleJavaScriptDialog', { accept }, message.sessionId).catch(() => {});
      }
      if (message.method === 'Target.targetCreated') {
        const info = message.params?.targetInfo;
        if (info?.type === 'page' && info.openerId) this.popups.push({ targetId: info.targetId, openerId: info.openerId });
        this.popups = this.popups.slice(-20);
      }
    });
  }

  async connectToPort(port) {
    const response = await this.fetchImpl('http://127.0.0.1:' + port + '/json/version');
    if (!response.ok) throw new Error('The local browser debugging endpoint is unavailable.');
    const version = await response.json();
    if (!version?.webSocketDebuggerUrl) throw new Error('The browser did not provide a debugging endpoint.');
    const ws = new URL(version.webSocketDebuggerUrl);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(ws.hostname)) {
      throw new Error('The browser returned a non-local debugging address. Connection refused.');
    }
    this.connection = await new CdpConnection(ws.toString(), this.WebSocketImpl).connect();
    this.port = Number(port);
    this.watchPage(this.connection);
    await this.connection.send('Target.setDiscoverTargets', { discover: true }).catch(() => {});
    const targets = await this.connection.send('Target.getTargets');
    let target = (targets.targetInfos || []).find(item => item.type === 'page' && item.url === 'about:blank');
    if (!target) target = (targets.targetInfos || []).find(item => item.type === 'page');
    if (!target) {
      const created = await this.connection.send('Target.createTarget', { url: 'about:blank' });
      target = { targetId: created.targetId };
    }
    await this.attach(target.targetId);
  }

  async connectExistingProfile(profile) {
    try {
      // Chrome leaves this file in its user-data directory while a remote-debug
      // session is alive. Reusing it avoids spawning a second browser that cannot
      // acquire the profile lock after Scold has been restarted.
      const data = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/);
      const port = Number(data[0]);
      if (Number.isInteger(port) && port > 0 && port < 65536) {
        await this.connectToPort(port);
        return true;
      }
    } catch {}
    return false;
  }

  async ensure(browser = null) {
    // Switch only between Scold-managed profiles; never attach to a personal profile.
    if ((browser === 'chrome' || browser === 'edge') && browser !== this.browserName) {
      this.connection?.close();
      this.connection = null;
      this.sessionId = null;
      this.targetId = null;
      this.browserName = browser;
    }
    if (this.connection && this.sessionId) {
      if (this.connection.socket?.readyState === 1 && Date.now() - this.lastProbe < 500) return;
      try {
        await this.connection.send('Runtime.evaluate', { expression: '1', returnByValue: true }, this.sessionId);
        this.lastProbe = Date.now();
        return;
      } catch { this.connection.close(); this.connection = null; this.sessionId = null; }
    }
    const profile = path.join(this.userDataPath, 'browser-profile-' + (this.background ? 'background-' : '') + this.browserName);
    await fs.mkdir(profile, { recursive: true });
    if (await this.connectExistingProfile(profile)) return;

    const executable = this.executable || await resolveBrowserExecutable(this.browserName);
    this.port = await reservePort();
    this.process = this.spawnImpl(executable, [
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=' + this.port,
      '--remote-allow-origins=*',
      '--user-data-dir=' + profile,
      '--no-first-run',
      '--no-default-browser-check',
      ...(this.background ? ['--headless=new', '--disable-background-timer-throttling'] : ['--new-window']),
      'about:blank'
    ], { detached: true, windowsHide: this.background, stdio: 'ignore' });
    // A failed launch emits an error event, which would otherwise end the main process.
    let launchError = null;
    this.process.once?.('error', error => { launchError = error; });
    this.process.unref?.();

    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (launchError) throw new Error('The browser could not be started: ' + String(launchError.message || launchError).slice(0, 300));
      try {
        await this.connectToPort(this.port);
        ready = true;
        break;
      } catch { await sleep(250); }
    }
    if (!ready) throw new Error('The browser started but its local control endpoint did not become ready.');
  }

  async attach(targetId) {
    const attached = await this.connection.send('Target.attachToTarget', { targetId, flatten: true });
    this.targetId = targetId;
    this.sessionId = attached.sessionId;
    this.lastProbe = 0;
    this.pageCache = null;
    await this.connection.send('Page.enable', {}, this.sessionId);
    await this.connection.send('Runtime.enable', {}, this.sessionId);
    return this.targetId;
  }

  async evaluate(expression) {
    const result = await this.connection.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    }, this.sessionId);
    if (result.exceptionDetails) throw new Error(String(result.exceptionDetails.exception?.description ||
      result.exceptionDetails.text || 'The page operation failed.').split('\n')[0].slice(0, 300));
    return result.result?.value;
  }

  async waitForPage(timeoutMs = 12000, expectedUrl = null) {
    const deadline = Date.now() + timeoutMs;
    const expected = expectedUrl ? new URL(expectedUrl) : null;
    while (Date.now() < deadline) {
      try {
        const page = await this.evaluate('({state:document.readyState,url:location.href})');
        if (page && (page.state === 'interactive' || page.state === 'complete')) {
          if (!expected) return;
          const current = new URL(page.url);
          const sameHost = current.hostname.replace(/^(www\.|m\.)/, '') === expected.hostname.replace(/^(www\.|m\.)/, '');
          const sameQuery = [...expected.searchParams].every(([key, value]) => current.searchParams.getAll(key).includes(value));
          if (sameHost && current.pathname === expected.pathname && sameQuery && (!expected.hash || current.hash === expected.hash)) return;
        }
      } catch {}
      await sleep(150);
    }
    if (expected) throw new Error('The requested page did not finish opening. Check the browser for a sign-in or consent prompt.');
  }

  // Wait for a click or key press to take effect. A navigation is followed to
  // whatever address it settles on; otherwise wait briefly for the page to react.
  async settle(before, timeoutMs = 8000, reactMs = 1200) {
    const started = Date.now();
    let changed = false, changedAt = 0, last = null, stable = 0;
    while (Date.now() - started < timeoutMs) {
      await sleep(100);
      let now = null;
      try { now = await this.evaluate('({ready:document.readyState,state:' + PAGE_TOOLS + '.state()})'); }
      catch (error) {
        // The old document is being replaced. A lost browser is a real failure.
        if (!this.connection || this.connection.socket && this.connection.socket.readyState !== 1) throw error;
        changed = true; last = null; continue;
      }
      if (now?.state !== before) changed = true;
      if (changed) changedAt ||= Date.now();
      stable = now?.state === last ? stable + 1 : 0;
      last = now?.state;
      // Clocks and animations never become still, so do not wait for them forever.
      if (changed && now?.ready !== 'loading' && (stable >= 1 || Date.now() - changedAt > 1500)) return { changed: now.state !== before };
      if (!changed && now?.ready === 'complete' && Date.now() - started >= reactMs) return { changed: false };
    }
    return { changed };
  }

  // Move to a tab the last action opened, so the task continues on the page it asked for.
  async followPopup(openerId) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const popup = this.popups.filter(item => item.openerId === openerId).at(-1);
      if (popup) {
        this.popups = [];
        try { await this.attach(popup.targetId); await this.waitForLoaded(); return true; }
        catch { await this.attach(openerId); return false; }
      }
      await sleep(50);
    }
    return false;
  }
  async waitForLoaded(timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const page = await this.evaluate('({state:document.readyState,url:location.href})');
        if (page?.state !== 'loading' && page?.url !== 'about:blank') return;
      } catch {}
      await sleep(100);
    }
  }

  // Pages rendered by scripts are often still empty when the document is ready.
  async waitForContent(timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    let last = -1;
    while (Date.now() < deadline) {
      try {
        const now = await this.evaluate('({ready:document.readyState,length:(document.body?.innerText||"").trim().length})');
        if (now?.length > 200 || now?.ready === 'complete' && now.length > 0 && now.length === last) return;
        last = now?.length ?? -1;
      } catch {}
      await sleep(120);
    }
  }

  takeDialogs() { const seen = this.dialogs || []; this.dialogs = []; return seen.length ? { dialogs: seen } : {}; }

  async navigate(value, browser = this.browserName, options = {}) {
    await this.ensure(browser);
    const url = validateWebUrl(value);
    const navigation = await this.connection.send('Page.navigate', { url }, this.sessionId);
    if (navigation.errorText) throw new Error('The browser could not open the page: ' + navigation.errorText);
    const target = new URL(url);
    const youtube = /^(?:www\.|m\.)?youtube\.com$/i.test(target.hostname);
    await this.waitForPage(youtube ? 5000 : 12000, youtube ? url : null);
    if (options.readPage === false) return {};
    await this.waitForContent();
    return { ...await this.readPage(), ...this.takeDialogs() };
  }

  async search(query, site = 'web', browser = this.browserName, options = {}) {
    const term = String(query || '').trim().slice(0, 500);
    if (!term) throw new Error('Enter something to search for.');
    const encoded = encodeURIComponent(term);
    const url = site === 'youtube'
      ? 'https://www.youtube.com/results?search_query=' + encoded
      : site === 'bing'
        ? 'https://www.bing.com/search?q=' + encoded
        : 'https://www.google.com/search?q=' + encoded;
    const page = await this.navigate(url, browser, options);
    return { search: term, site: site === 'youtube' || site === 'bing' ? site : 'web', ...page };
  }

  async readPage() {
    await this.ensure();
    if (this.pageCache && Date.now() - this.pageCache.at < 250) return this.pageCache.page;
    const page = await this.evaluate('(() => { const tools = ' + PAGE_TOOLS + ';' +
      'const links = tools.links().map(a => ({ text: tools.textOf(a), url: a.href })).slice(0, 35);' +
      'const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(tools.visible)' +
      '.map(h => tools.clean(h.innerText, 300)).filter(Boolean).slice(0, 30);' +
      'const fields = tools.fields().map(tools.describeField).filter(x => x.label).slice(0, 25);' +
      'const buttons = [...new Set(tools.clickables().filter(el => el.tagName !== "A" && el.tagName !== "LABEL")' +
      '.map(el => tools.labelOf(el).slice(0, 80) + (/^(checkbox|radio)$/.test(el.type || "") ? (el.checked ? " [checked]" : " [unchecked]") : "")).filter(x => x && !x.startsWith(" [")))].slice(0, 40);' +
      // Controls come before the long text so shortened observations keep them.
      'return {title: document.title || "", url: location.href, readyState: document.readyState, headings, fields, buttons,' +
      'text: (document.body?.innerText || "").slice(0, ' + MAX_PAGE_TEXT + '), links};' +
      '})()');
    const result = page || { title: '', url: '', text: '', links: [] };
    this.pageCache = { at: Date.now(), page: result };
    return result;
  }

  async inspectClick(args = {}) {
    await this.ensure();
    const text = String(args.text || '').trim().slice(0, 200);
    const index = Number.isInteger(args.index) ? args.index : -1;
    const selector = String(args.selector || '').slice(0, 300);
    if (!text && index < 0 && !selector) throw notRun('Provide visible link or button text, or a link index.');
    const script = '(() => { const tools = ' + PAGE_TOOLS + ';' +
      'const el = tools.findClick(' + JSON.stringify({ text, index, selector }) + ');' +
      'if (!el) return {ok:false, message:"No matching visible link or button was found. Available: " +' +
      '([...new Set(tools.clickables().map(tools.labelOf).filter(Boolean))].slice(0, 12).map(x => x.slice(0, 40)).join(" | ") || "none") + "."};' +
      'if (el.disabled || el.getAttribute("aria-disabled") === "true") return {ok:false, message:"That control is disabled: " + tools.labelOf(el)};' +
      // A button outside a form also reports type "submit", but submits nothing.
      'return {ok:true, label:tools.labelOf(el), href:el.href||"", submit:!!el.form && /^(submit|image)$/.test(el.type || ""),button:!el.href};' +
      '})()';
    const result = await this.evaluate(script);
    if (!result?.ok) throw notRun(result?.message || 'Could not inspect that browser control.');
    return { ...result, requiresApproval: !!result.submit || SENSITIVE_LABEL.test(result.label + ' ' + result.href) };
  }

  async click(args = {}) {
    this.pageCache = null;
    const target = await this.inspectClick(args);
    // Bind the user's approval to the exact visible control inspected above.
    if (args.expectedLabel && args.expectedLabel !== target.label) {
      throw notRun("The browser target changed after review. Inspect it again before clicking.");
    }
    if (args.expectedHref && args.expectedHref !== target.href) {
      throw notRun("The browser link changed after review. Inspect it again before clicking.");
    }
    if (target.requiresApproval && args.allowSensitive !== true) {
      throw notRun("This browser action requires explicit user approval before it can run.");
    }
    const text = String(args.text || '').trim().slice(0, 200);
    const index = Number.isInteger(args.index) ? args.index : -1;
    const selector = String(args.selector || '').slice(0, 300);
    // Dispatch a real click so page handlers, client-side routing and link targets
    // behave as they do for a person. The label is matched once more in the page.
    const script = '(() => { const tools = ' + PAGE_TOOLS + ';' +
      'const el = tools.findClick(' + JSON.stringify({ text, index, selector }) + ');' +
      'if (!el || tools.labelOf(el) !== ' + JSON.stringify(target.label) + ' || (el.href || "") !== ' + JSON.stringify(target.href || '') + ')' +
      ' return {ok:false,message:"The browser control changed before the click."};' +
      'if (el.href && !/^https?:/i.test(el.href)) return {ok:false,message:"This link uses a non-web protocol and was not opened."};' +
      'const before = tools.state(); el.scrollIntoView?.({block:"center",inline:"nearest"});' +
      // Return before the click so a dialog or navigation cannot lose the result.
      // Menus and custom widgets often listen for the press rather than the click.
      'setTimeout(() => { const box = el.getBoundingClientRect(), at = {bubbles:true,cancelable:true,composed:true,view:window,button:0,' +
      'clientX:box.x + box.width / 2,clientY:box.y + box.height / 2};' +
      'el.dispatchEvent(new PointerEvent("pointerdown", {...at,pointerType:"mouse",isPrimary:true,buttons:1}));' +
      'el.dispatchEvent(new MouseEvent("mousedown", {...at,buttons:1})); el.focus?.({preventScroll:true});' +
      'el.dispatchEvent(new PointerEvent("pointerup", {...at,pointerType:"mouse",isPrimary:true}));' +
      'el.dispatchEvent(new MouseEvent("mouseup", at)); el.click(); }, 0); return {ok:true,before};' +
      '})()';
    const opener = this.targetId;
    this.popups = []; this.dialogs = [];
    const result = await this.evaluate(script);
    if (!result?.ok) throw notRun(result?.message || 'The browser could not click that control.');
    const settled = await this.settle(result.before);
    const newTab = await this.followPopup(opener);
    this.pageCache = null;
    const page = await this.readPage();
    return { clicked: target.label, url: page.url, changed: newTab || settled.changed, ...(newTab ? { newTab } : {}),
      ...this.takeDialogs(), page };
  }

  async inspectKey(value) {
    let key;
    try { key = normalizeKey(value); } catch (error) { throw notRun(error.message); }
    await this.ensure();
    const state = await this.evaluate('(() => {' +
      'const el = document.activeElement; const form = el?.closest("form");' +
      'const button = form?.querySelector(\'button[type="submit"],button:not([type]),input[type="submit"],input[type="image"]\');' +
      'const clean = value => String(value || "").replace(/\\s+/g, " ").trim().slice(0, 80);' +
      'return {activeTag:el?.tagName||"",inForm:!!form,submitLabel:clean(button && (button.innerText || button.value || button.getAttribute("aria-label"))),' +
      'label:/^(BUTTON|A)$/.test(el?.tagName || "") ? clean(el.innerText || el.getAttribute("aria-label")) : "",multiline:!!el && (el.isContentEditable || el.tagName === "TEXTAREA"),hasSubmit:!!form && (el.tagName !== "TEXTAREA" || el.type === "submit")};' +
      '})()');
    // Browsers submit single-field forms on Enter even without a submit button.
    return { ...state, requiresApproval: key.key === 'Enter' && !key.modifiers && !!state?.inForm && !!state?.hasSubmit };
  }

  async type(args = {}) {
    await this.ensure();
    this.pageCache = null;
    const text = String(args.text || '');
    if (!text || text.length > 4000 || text.includes('\0')) throw notRun('Enter up to 4,000 characters of ordinary text.');
    const selector = String(args.selector || '').trim().slice(0, 300), label = String(args.label || '').trim().slice(0, 200);
    const locate = JSON.stringify({ selector, label });
    const focused = await this.evaluate('(() => { const tools = ' + PAGE_TOOLS + ';' +
      'const el = tools.findField(' + locate + ');' +
      'if (!tools.isField(el)) return {ok:false,message:"No matching text field. Use the label of a visible field: " +' +
      '(tools.fields().map(tools.fieldLabel).filter(Boolean).slice(0, 12).join(" | ") || "none found")};' +
      'if (tools.sensitive(el)) return {ok:false,message:"Scold will not type passwords, payment details, security codes or bank account details into a browser page."};' +
      'if (el.disabled || el.readOnly) return {ok:false,message:"That field is read-only: " + tools.fieldLabel(el)};' +
      'if (el.tagName === "SELECT") {' +
      'const wanted = ' + JSON.stringify(text.trim().toLowerCase()) + ', options = [...el.options].filter(o => !o.disabled);' +
      'const pick = options.find(o => o.text.trim().toLowerCase() === wanted) || options.find(o => o.value.toLowerCase() === wanted) || options.find(o => o.text.trim().toLowerCase().includes(wanted));' +
      'if (!pick) return {ok:false,message:"That list has no such option. Available: " + options.slice(0, 15).map(o => o.text.trim()).join(" | ")};' +
      'el.focus(); el.value = pick.value; el.dispatchEvent(new Event("input", {bubbles:true})); el.dispatchEvent(new Event("change", {bubbles:true}));' +
      'return {ok:true,selected:pick.text.trim(),field:tools.fieldLabel(el),verified:el.selectedOptions[0] === pick}; }' +
      // Selecting existing text here avoids platform-specific select-all shortcuts.
      'el.focus();' + (args.replace === true ? 'if (el.select) el.select(); else getSelection().selectAllChildren(el);' : '') +
      'return {ok:true,field:tools.fieldLabel(el)};' +
      '})()');
    if (!focused?.ok) throw notRun(focused?.message || 'Could not focus a safe text field.');
    if (focused.selected != null) return { selected: focused.selected, field: focused.field, verified: focused.verified, changed: true };
    await this.connection.send('Input.insertText', { text }, this.sessionId);
    this.pageCache = null;
    // Read the focused field back locally. Only whether it matched leaves the page.
    const verified = await this.evaluate('(() => { const tools = ' + PAGE_TOOLS + '; const el = document.activeElement;' +
      'const squash = value => String(value || "").replace(/\\s+/g, " ").trim();' +
      'return tools.isField(el) && squash(tools.valueOf(el)).includes(squash(' + JSON.stringify(text) + ')); })()').catch(() => false);
    return { typedCharacters: text.length, field: focused.field || '', verified: verified === true };
  }

  async pressKey(value, allowSubmit = false) {
    await this.ensure();
    this.pageCache = null;
    const safety = await this.inspectKey(value);
    if (safety.requiresApproval && !allowSubmit) return { ...safety, blocked: true, message: 'This Enter key would submit a form. Ask for confirmation before submitting.' };
    const key = normalizeKey(value);
    // Enter and Space act on the character event, so they need their text.
    const text = key.modifiers & ~8 ? '' : key.key === 'Enter' ? '\r' : key.key === ' ' ? ' '
      : /^[A-Z0-9]$/.test(key.key) ? (key.modifiers & 8 ? key.key : key.key.toLowerCase()) : '';
    const before = await this.evaluate(PAGE_TOOLS + '.state()');
    const opener = this.targetId;
    this.popups = []; this.dialogs = [];
    const base = { key: key.key, code: key.code, windowsVirtualKeyCode: key.windowsVirtualKeyCode, modifiers: key.modifiers };
    await this.connection.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? { text } : {}) }, this.sessionId);
    await this.connection.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, this.sessionId);
    const settled = await this.settle(before, 8000, key.key === 'Enter' ? 1200 : 300);
    const newTab = await this.followPopup(opener);
    this.pageCache = null;
    return { pressed: key.key, changed: newTab || settled.changed, ...this.takeDialogs() };
  }

  async scroll(direction = 'down') {
    if (!['up', 'down', 'top', 'bottom'].includes(direction)) throw notRun('Scroll up, down, top or bottom.');
    await this.ensure();
    this.pageCache = null;
    const result = await this.evaluate('(async () => { const direction = ' + JSON.stringify(direction) + ', before = scrollY;' +
      'const step = Math.round(innerHeight * .85), max = document.documentElement.scrollHeight;' +
      'scrollTo({ top: direction === "top" ? 0 : direction === "bottom" ? max : scrollY + (direction === "up" ? -step : step), behavior: "instant" });' +
      'await new Promise(resolve => setTimeout(resolve, 350));' +
      'return { changed: scrollY !== before, atTop: scrollY <= 1, atBottom: scrollY + innerHeight >= document.documentElement.scrollHeight - 2,' +
      'visibleText: [...document.querySelectorAll("h1,h2,h3,h4,p,li,td,a,button,span")].filter(el => { const r = el.getBoundingClientRect();' +
      'return r.height && r.bottom > 0 && r.top < innerHeight && ![...el.children].some(child => child.innerText?.trim()); })' +
      '.map(el => el.innerText.trim()).filter(Boolean).join("\\n").slice(0, 4000) }; })()');
    return { scrolled: direction, ...result };
  }

  async media(action) {
    await this.ensure();
    const allowed = ['play', 'pause', 'next', 'previous', 'mute', 'unmute', 'status'];
    if (!allowed.includes(action)) throw new Error('Supported media actions: ' + allowed.join(', '));
    if (action === 'play') {
      const playback = await this.evaluate(`(async () => {
        let previous = null, state = null, attempted = false;
        for (let attempt = 0; attempt < 10; attempt++) {
          const video = document.querySelector('video');
          if (video) {
            if (video.paused && !attempted) {
              attempted = true;
              try { const started = video.play(); if (started) started.catch(() => {}); } catch {}
            }
            state = { paused: video.paused, currentTime: video.currentTime, muted: video.muted,
              ad: !!document.querySelector('.html5-video-player.ad-showing') };
            if (!state.paused && !state.ad && previous !== null && state.currentTime > previous + 0.1)
              return { state, verified: true };
            previous = state.currentTime;
          }
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        return { state, verified: false };
      })()`);
      return { action, ...playback };
    }
    const result = await this.evaluate('(() => {' +
      'const video = document.querySelector("video"); const action = ' + JSON.stringify(action) + ';' +
      'const button = word => document.querySelector(".ytp-" + word + "-button") || [...document.querySelectorAll("button[aria-label]")].find(el => (el.getAttribute("aria-label")||"").toLowerCase().startsWith(word));' +
      'if (action === "pause") { if (video) video.pause(); else button("pause")?.click(); }' +
      'else if (action === "next") button("next")?.click();' +
      'else if (action === "previous") button("prev")?.click();' +
      'else if (action === "mute" && video) video.muted = true;' +
      'else if (action === "unmute" && video) video.muted = false;' +
      'return {hasMedia:!!video,paused:video?video.paused:null,muted:video?video.muted:null,currentTime:video?Math.round(video.currentTime):null,duration:video&&Number.isFinite(video.duration)?Math.round(video.duration):null};' +
      '})()');
    return { action, state: result, verified: true };
  }

  async youtubePlay(query, browser = this.browserName, request = '') {
    const term = String(query || '').trim().slice(0, 300);
    if (!term) throw new Error('Tell Scold which song or video to play.');
    let searchTerm = term;
    let ranked = [];
    for (let searchAttempt = 0; searchAttempt < 2; searchAttempt++) {
      await this.search(searchTerm, 'youtube', browser, { readPage: false });
      // Extract cards as they hydrate, without a separate count or full-page read.
      const candidateExpression = `(() => {
        const seen = new Set();
        return [...document.querySelectorAll('ytd-video-renderer,yt-lockup-view-model')].map(card => {
          const a = card.querySelector('a#video-title, a.yt-lockup-metadata-view-model__title, a[href^="/watch"][title]');
          const channel = card.querySelector('#channel-name, .yt-content-metadata-view-model__metadata-row');
          const ad = !!card.closest('ytd-ad-slot-renderer, ytd-promoted-sparkles-web-renderer');
          return { title: (a?.innerText || a?.getAttribute('title') || a?.getAttribute('aria-label') || '').trim(),
            url: a?.href || '', channel: (channel?.innerText || '').trim(), ad };
        }).filter(x => x.title && x.url && !x.ad && !seen.has(x.url) && seen.add(x.url)).slice(0, 15);
      })()`;
      let pageCandidates = [];
      const deadline = Date.now() + 4800;
      do {
        pageCandidates = await this.evaluate(candidateExpression);
        if (!Array.isArray(pageCandidates) || pageCandidates.length) break;
        await sleep(200);
      } while (Date.now() < deadline);
      ranked = normalizeYouTubeCandidates(pageCandidates).map(item => ({ ...item, score: scoreYouTubeResult(term, item.title, item.channel) }));
      let decision = { index: -1, searchQuery: '' };
      if (this.selectMediaResult) {
        try { decision = await this.selectMediaResult(request || term, searchTerm, ranked); }
        catch { /* Leave uncertain results unselected if the model is unavailable. */ }
      } else if (ranked.length) {
        const exact = ranked.map((item, index) => ({ item, index })).filter(({ item }) => item.score === 1);
        if (exact.length === 1) decision.index = exact[0].index;
      }
      const best = ranked[decision.index];
      if (best && /^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?/.test(best.url)) {
        await this.navigate(best.url, browser, { readPage: false });
        let playback = await this.media('play');
        if (!playback.verified) {
          await sleep(400);
          playback = await this.media('play');
        }
        return { found: true, title: best.title, channel: best.channel, url: best.url, playback };
      }
      if (!decision.searchQuery || decision.searchQuery.toLowerCase() === searchTerm.toLowerCase()) break;
      searchTerm = decision.searchQuery;
    }
    return { found: false, query: term, candidates: ranked.slice(0, 8).map(({title,channel,url,score}) => ({title,channel,url,score})) };
  }

  async tabs(action = 'list', targetId = '') {
    await this.ensure();
    if (action === 'new') {
      const target = await this.connection.send('Target.createTarget', { url: 'about:blank' });
      await this.attach(target.targetId);
    } else if (action === 'close') {
      if (!targetId) targetId = this.targetId;
      await this.connection.send('Target.closeTarget', { targetId });
      const remaining = await this.connection.send('Target.getTargets');
      const next = (remaining.targetInfos || []).find(item => item.type === 'page');
      if (next) await this.attach(next.targetId);
      else { const target = await this.connection.send('Target.createTarget', { url: 'about:blank' }); await this.attach(target.targetId); }
    }
    const result = await this.connection.send('Target.getTargets');
    return (result.targetInfos || []).filter(item => item.type === 'page').map(item => ({
      id: item.targetId, title: item.title, url: item.url, active: item.targetId === this.targetId
    }));
  }

  async action(payload = {}) {
    const type = String(payload.type || '');
    // An instant command acts on the page already open; it never starts a browser.
    if (payload.reuseOnly === true && !this.connection) throw notRun('No Scold browser is open.');
    // Reads may share a very short-lived observation. Every action invalidates it.
    if (!['read', 'inspect_click', 'inspect_key'].includes(type)) this.pageCache = null;
    if (type === 'start') {
      await this.ensure(payload.browser);
      return { started: true, browser: this.browserName };
    }
    if (type === 'search') return this.search(payload.query, payload.site, payload.browser);
    if (type === 'navigate') return this.navigate(payload.url, payload.browser);
    if (type === 'read') return this.readPage();
    if (type === 'inspect_click') return this.inspectClick(payload);
    if (type === 'click') return this.click(payload);
    if (type === 'inspect_key') return this.inspectKey(payload.key);
    if (type === 'type') return this.type(payload);
    if (type === 'scroll') return this.scroll(payload.direction);
    if (type === 'key') return this.pressKey(payload.key, payload.allowSubmit === true);
    if (type === 'media') return this.media(payload.action);
    if (type === 'youtube_play') return this.youtubePlay(payload.query, payload.browser, payload.request);
    if (type === 'tabs') return this.tabs(payload.action, payload.targetId);
    throw new Error('Unsupported browser operation: ' + type);
  }
  async startRecording() {
    await this.ensure('chrome');
    if (this.recording) throw new Error('A browser demonstration is already recording.');
    const sessionId = this.sessionId;
    const steps = [];
    const unsubscribe = this.connection.onEvent(message => {
      if (message.sessionId !== sessionId || steps.length >= 40) return;
      if (message.method === 'Runtime.bindingCalled' && message.params?.name === 'scoldDemo') {
        try {
          const item = JSON.parse(message.params.payload);
          if (item.type === 'click' && typeof item.text === 'string' && item.text.trim())
            steps.push({ type: 'click', text: item.text.trim().slice(0, 120), selector: String(item.selector || '').slice(0, 300) });
          if (item.type === 'field' && typeof item.selector === 'string' && item.selector)
            steps.push({ type: 'field', selector: item.selector.slice(0, 300), label: String(item.label || 'Text field').slice(0, 120) });
        } catch {}
      }
      if (message.method === 'Page.frameNavigated' && !message.params?.frame?.parentId) {
        try {
          const url = new URL(message.params.frame.url);
          if (['https:', 'http:'].includes(url.protocol)) {
            url.search = ''; url.hash = '';
            steps.push({ type: 'navigate', url: url.toString() });
          }
        } catch {}
      }
    });
    try {
      await this.connection.send('Runtime.addBinding', { name: 'scoldDemo' }, sessionId);
      const script = '(' + installDemoRecorder.toString() + ')();';
      const added = await this.connection.send('Page.addScriptToEvaluateOnNewDocument', { source: script }, sessionId);
      await this.evaluate(script);
      const current = await this.evaluate('location.href');
      try {
        const url = new URL(current);
        if (['https:', 'http:'].includes(url.protocol)) {
          url.search = ''; url.hash = ''; steps.unshift({ type: 'navigate', url: url.href });
        }
      } catch {}
      await this.connection.send('Target.activateTarget', { targetId: this.targetId });
      this.recording = { steps, unsubscribe, sessionId, scriptId: added.identifier };
      return { recording: true };
    } catch (error) { unsubscribe(); throw error; }
  }
  async stopRecording() {
    const recording = this.recording;
    if (!recording) throw new Error('No browser demonstration is recording.');
    this.recording = null; recording.unsubscribe();
    try { await this.evaluate('if(window.__scoldDemoHandlers){document.removeEventListener("click",window.__scoldDemoHandlers.click,true);document.removeEventListener("change",window.__scoldDemoHandlers.change,true);delete window.__scoldDemoHandlers;}'); } catch {}
    try { await this.connection.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: recording.scriptId }, recording.sessionId); } catch {}
    try { await this.connection.send('Runtime.removeBinding', { name: 'scoldDemo' }, recording.sessionId); } catch {}
    return { steps: recording.steps };
  }
}

function registerBrowser(options = {}) {
  if (!ipcMain?.handle) throw new Error('Browser IPC is available only in the Electron main process.');
  const controllers = new Map();
  ipcMain.handle('fluffy:browser:action', async (_event, payload) => {
    const mode = payload?.background === true ? 'background' : 'visible';
    let controller = controllers.get(mode);
    if (!controller) {
      const getPath = options.getUserDataPath || (() => process.cwd());
      controller = new BrowserSessions(new BrowserController({ userDataPath: getPath(), background: mode === 'background', selectMediaResult: options.selectMediaResult }));
      controllers.set(mode, controller);
    }
    return controller.run(payload);
  });
  // Close the invisible browser with Scold. A visible window may hold the user's work,
  // so only disconnect from it; the next launch reconnects to the same profile.
  // Returns null when nothing needs to be waited for.
  return () => {
    const background = controllers.get('background');
    controllers.get('visible')?.controller.connection?.close();
    controllers.clear();
    return background ? background.close() : null;
  };
}

module.exports = {
  BrowserController, CdpConnection, pageTools, validateWebUrl,
  browserCandidates, normalizeKey, scoreYouTubeResult, normalizeYouTubeCandidates, installDemoRecorder, registerBrowser, resolveBrowserExecutable
};
