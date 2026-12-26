'use strict';
// Drives a real Chromium against a local page. Skipped when no browser is available.
// Set SCOLD_TEST_BROWSER to an executable path to choose one.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { BrowserController } = require('../browser');
const { BrowserSessions } = require('../browser-sessions');

const executable = [process.env.SCOLD_TEST_BROWSER, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find(file => file && fs.existsSync(file));
const page = (title, body) => '<!doctype html><title>' + title + '</title><body>' + body;
const HOME = page('Home', `
  <form action="/results"><input name="q" aria-label="Search box"></form>
  <a href="/old">Old address</a>
  <a href="/new" target="_blank">New tab link</a>
  <a href="/new" onclick="event.preventDefault();document.title='Routed'">Client route</a>
  <button>Sign in with Google</button><button onclick="document.title='Signed'">Sign in</button>
  <button onclick="alert('Saved!');document.title='After alert'">Show alert</button>
  <button onclick="document.title=confirm('Erase it?')?'Erased':'Kept'">Ask first</button>
  <button id="menu" onclick="0">Menu</button><button disabled>Unavailable</button><button>Does nothing</button>
  <button onclick="this.nextElementSibling.textContent=Number(this.nextElementSibling.textContent)+1">Next</button><b>1</b>
  <label><input type="checkbox" id="agree"> Agree to terms</label>
  <label>Colour <select><option>Red</option><option>Blue</option></select></label>
  <label>Notes <textarea>old text</textarea></label>
  <label>Password <input type="password"></label>
  <div style="height:3000px"></div><p>Bottom line</p>
  <script>document.querySelector('#menu').addEventListener('pointerdown',()=>{document.title='Menu open'})</script>`);

test('real browser actions take effect and report what they observed', { skip: !executable && 'no Chromium available', timeout: 120000 }, async t => {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    response.setHeader('content-type', 'text/html');
    if (url.pathname === '/old') { response.statusCode = 302; response.setHeader('location', '/new'); return response.end(); }
    if (url.pathname === '/new') return response.end(page('New', '<h1>Destination</h1>'));
    if (url.pathname === '/late') return response.end(page('Late', '<main></main><script>setTimeout(()=>{document.querySelector("main").textContent="Rendered late"},500)</script>'));
    if (url.pathname === '/clock') return response.end(page('Clock', '<p>0</p><button>Tick</button><script>setInterval(()=>{document.querySelector("p").textContent=performance.now()},20)</script>'));
    if (url.pathname === '/results') return response.end(page('Results', '<h1>Results for ' + url.searchParams.get('q').replace(/\W/g, '') + '</h1>'));
    response.end(HOME);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-browser-test-'));
  let child;
  const browser = new BrowserController({ userDataPath: profile, background: true, executable,
    spawnImpl: (file, args, options) => (child = spawn(file, [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), ...args], options)) });
  t.after(async () => {
    const exited = child && new Promise(resolve => child.once('exit', resolve));
    try { await browser.connection?.send('Browser.close'); } catch {}
    browser.connection?.close();
    if (exited) await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5000).unref())]);
    server.closeAllConnections?.(); server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const step = (name, run) => t.test(name, async () => { await browser.navigate(base + '/'); await run(); });

  await step('a page read lists its fields and buttons without exposing values', async () => {
    const seen = await browser.readPage();
    assert.ok(seen.buttons.includes('Sign in') && seen.buttons.includes('Agree to terms [unchecked]'));
    assert.deepEqual(seen.fields.find(x => x.label.startsWith('Colour')).options, ['Red', 'Blue']);
    assert.equal(seen.fields.find(x => x.label.startsWith('Notes')).filled, true);
    assert.equal(seen.fields.find(x => x.label.startsWith('Password')).blocked, true);
    assert.ok(!JSON.stringify(seen.fields).includes('old text'));
    assert.ok(JSON.stringify(seen).indexOf('"fields"') < JSON.stringify(seen).indexOf('"text"'));
  });
  await step('Enter submits a form after typing by label', async () => {
    const typed = await browser.type({ text: 'cats', label: 'Search box' });
    assert.equal(typed.verified, true);
    assert.equal((await browser.inspectKey('Enter')).requiresApproval, true);
    assert.equal((await browser.pressKey('Enter')).blocked, true);
    assert.equal((await browser.pressKey('Enter', true)).changed, true);
    assert.match((await browser.readPage()).text, /Results for cats/);
  });
  await step('a link that redirects is followed to its destination', async () => {
    assert.equal((await browser.click({ text: 'Old address' })).page.title, 'New');
  });
  await step('client-side routes run the page handler', async () => {
    assert.equal((await browser.click({ text: 'Client route' })).page.title, 'Routed');
  });
  await step('an exact name wins over an earlier partial match and needs no review', async () => {
    assert.equal((await browser.inspectClick({ text: 'Sign in' })).requiresApproval, false);
    const result = await browser.click({ text: 'Sign in' });
    assert.deepEqual([result.clicked, result.page.title, result.changed], ['Sign in', 'Signed', true]);
  });
  await step('menus that react to the press open', async () => {
    assert.equal((await browser.click({ text: 'Menu' })).page.title, 'Menu open');
  });
  await step('alerts are acknowledged and questions declined, and both are reported', async () => {
    const alerted = await browser.click({ text: 'Show alert' });
    assert.equal(alerted.page.title, 'After alert');
    assert.deepEqual(alerted.dialogs, [{ type: 'alert', message: 'Saved!', response: 'accepted' }]);
    const asked = await browser.click({ text: 'Ask first' });
    assert.equal(asked.page.title, 'Kept');
    assert.equal(asked.dialogs[0].response, 'dismissed');
  });
  await step('checkboxes, lists and replacement text can be changed', async () => {
    assert.equal((await browser.click({ text: 'Agree to terms' })).changed, true);
    assert.ok((await browser.readPage()).buttons.includes('Agree to terms [checked]'));
    assert.deepEqual(await browser.type({ label: 'Colour', text: 'blue' }).then(x => [x.selected, x.verified]), ['Blue', true]);
    await browser.type({ label: 'Notes', text: 'new', replace: true });
    assert.equal(await browser.evaluate('document.querySelector("textarea").value'), 'new');
  });
  await step('a control without an effect is reported as unchanged', async () => {
    await browser.click({ text: 'Does nothing' });
    assert.equal((await browser.click({ text: 'Does nothing' })).changed, false);
  });
  await step('rejected actions say that nothing ran', async () => {
    await assert.rejects(browser.click({ text: 'Missing' }), /Available: .*Sign in.*No action was run\./);
    await assert.rejects(browser.click({ text: 'Unavailable' }), /disabled.*No action was run\./);
    await assert.rejects(browser.type({ label: 'Password', text: 'x' }), /will not type passwords.*No action was run\./);
    await assert.rejects(browser.type({ label: 'Colour', text: 'Green' }), /Red \| Blue.*No action was run\./);
  });
  await step('scrolling reports position and visible text', async () => {
    assert.equal((await browser.scroll('down')).changed, true);
    const bottom = await browser.scroll('bottom');
    assert.equal(bottom.atBottom, true);
    assert.match(bottom.visibleText, /Bottom line/);
  });
  await step('a link opened in a new tab becomes the active tab', async () => {
    const sessions = new BrowserSessions(browser);
    const first = browser.targetId;
    const result = await sessions.run({ type: 'click', text: 'New tab link', sessionId: 'a' });
    assert.deepEqual([result.newTab, result.page.title], [true, 'New']);
    const tabs = await sessions.run({ type: 'tabs', action: 'list', sessionId: 'a' });
    assert.equal(tabs.length, 2);
    await sessions.run({ type: 'tabs', action: 'switch', targetId: first, sessionId: 'a' });
    assert.equal((await sessions.run({ type: 'read', sessionId: 'a' })).title, 'Home');
    await assert.rejects(sessions.run({ type: 'tabs', action: 'switch', targetId: 'other', sessionId: 'a' }), /belongs to another task/);
  });
  await t.test('late content is awaited and constant motion does not stall a click', async () => {
    assert.match((await browser.navigate(base + '/late')).text, /Rendered late/);
    await browser.navigate(base + '/clock');
    const started = Date.now();
    await browser.click({ text: 'Tick' });
    assert.ok(Date.now() - started < 5000);
  });
});

test('a browser that cannot start is a task error rather than a crash', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-browser-test-'));
  try {
    const browser = new BrowserController({ userDataPath: profile, executable: path.join(profile, 'missing-browser') });
    await assert.rejects(browser.ensure(), /could not be started/);
  } finally { fs.rmSync(profile, { recursive: true, force: true }); }
});
