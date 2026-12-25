'use strict';
// Exercises Scold's browser controller against an isolated local fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { BrowserController } = require('../browser');

(async () => {
  const work = path.resolve(__dirname, '..', 'work');
  await fs.mkdir(work, { recursive: true });
  const profile = await fs.mkdtemp(path.join(work, 'browser-smoke-'));
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(req.url === '/next' ? '<title>Next page</title><h1>Next page</h1>' :
      '<title>Scold fixture</title><h1>Fixture</h1><input id="entry"><button type="button" onclick="document.querySelector(\'#result\').textContent=document.querySelector(\'#entry\').value">Apply</button><p id="result"></p><a href="/next">Next page</a>');
  });
  let browser;
  const results = [];
  async function check(name, fn) {
    const start = performance.now();
    try { await fn(); results.push({ name, passed: true, ms: Math.round(performance.now() - start) }); }
    catch (error) { results.push({ name, passed: false, error: error.message }); }
  }
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port;
    browser = new BrowserController({ userDataPath: profile,
      spawnImpl: (exe, args, options) => spawn(exe, ['--headless=new', ...args], { ...options, windowsHide: true }) });
    await check('navigate and read', async () => {
      const page = await browser.navigate(url);
      assert.equal(page.title, 'Scold fixture');
      assert.ok(page.links.some(link => link.text === 'Next page'));
    });
    await check('type and click', async () => {
      await browser.type({ selector: '#entry', text: 'Local sample' });
      await browser.click({ text: 'Apply' });
      assert.match((await browser.readPage()).text, /Local sample/);
    });
    await check('follow link', async () => {
      await browser.click({ text: 'Next page' });
      assert.equal((await browser.readPage()).title, 'Next page');
    });
    await check('tab lifecycle', async () => {
      const tabs = await browser.tabs('new');
      assert.ok(tabs.length >= 2);
      assert.ok((await browser.tabs('close')).length >= 1);
    });
  } finally {
    try { await browser?.connection?.send('Browser.close'); } catch {}
    browser?.connection?.close();
    if (browser?.process?.exitCode === null) browser.process.kill();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 }).catch(() => {});
  }
  console.log(JSON.stringify(results, null, 2));
  if (results.some(result => !result.passed)) process.exitCode = 1;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
