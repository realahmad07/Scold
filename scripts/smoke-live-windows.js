'use strict';
// Opt-in Windows integration check. Uses an isolated Scold profile and synthetic prompts.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');

if (process.platform !== 'win32' || !process.argv.includes('--live')) {
  console.error('Run on Windows with --live.');
  app.exit(1);
} else {
  const root = path.resolve(__dirname, '..');
  const source = path.join(app.getPath('appData'), 'fluffy-scold');
  const work = path.join(root, 'work');
  fs.mkdirSync(work, { recursive: true });
  const profile = fs.mkdtempSync(path.join(work, 'live-window-'));
  const removeTestKey = () => { try { fs.rmSync(path.join(profile, 'provider-groq.bin'), { force: true }); } catch {} };
  process.once('exit', removeTestKey);
  // Windows safeStorage uses the profile's Local State together with the encrypted key.
  for (const name of ['Local State', 'provider-groq.bin']) fs.copyFileSync(path.join(source, name), path.join(profile, name));
  app.setPath('userData', profile);
  const { presets } = require('../model-client');
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    provider: 'groq', model: presets.groq.model, apiBase: presets.groq.base,
    apiMode: presets.groq.mode, personality: 'adaptive', speakReplies: false
  }));
  require('../main');
  const voiceOnly = process.argv.includes('--voice-only');
  const browserOnly = process.argv.includes('--browser-only');
  if (voiceOnly) {
    // Exercise the real renderer event path without sending ambient speech
    // from the microphone to the provider during the synthetic test.
    ipcMain.removeHandler('fluffy:voice:start');
    ipcMain.removeHandler('fluffy:voice:stop');
    ipcMain.handle('fluffy:voice:start', (event, options) => {
      setTimeout(() => { if (!event.sender.isDestroyed()) event.sender.send('fluffy:voice:event', { id: options.id, type: 'ready' }); }, 20);
      return { id: options.id };
    });
    ipcMain.handle('fluffy:voice:stop', () => true);
  }

  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(check, timeout = 45000) {
    const deadline = performance.now() + timeout;
    do { const result = await check(); if (result) return result; await delay(180); } while (performance.now() < deadline);
    throw new Error('Timed out waiting for the Scold window.');
  }
  function helper(args, input = '') {
    return new Promise((resolve, reject) => {
      const child = spawn(path.join(root, 'native', 'FluffyDesktop.exe'), args, { windowsHide: true });
      let out = '', err = '';
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      child.stdout.on('data', text => { out += text; });
      child.stderr.on('data', text => { err += text; });
      child.on('error', reject);
      child.on('close', code => code === 0 ? resolve(out) : reject(new Error(err.trim() || 'Native helper failed.')));
      child.stdin.end(input);
    });
  }
  function handle(win) { return win.getNativeWindowHandle().readBigUInt64LE().toString(); }
  async function control(win, role, name) {
    const lines = await helper(['--elements-window', handle(win), '1280', '800']);
    return lines.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)).find(item => item.role === role && item.name === name);
  }
  async function act(win, role, name, text) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.show(); win.focus();
    await delay(300);
    const item = await until(() => control(win, role, name), 10000);
    const action = { type: text === undefined ? 'uia_click' : 'uia_type', elementId: item.id,
      expectedName: item.name, x: Math.floor(item.x + item.width / 2), y: Math.floor(item.y + item.height / 2),
      ...(text === undefined ? {} : { text }) };
    await helper([], JSON.stringify({ windowHandle: handle(win), width: 1280, height: 800, backgroundControl: true, actions: [action] }));
  }
  const results = [];
  async function check(name, fn) {
    const start = performance.now();
    console.log('Starting ' + name);
    try { await fn(); results.push({ name, passed: true, ms: Math.round(performance.now() - start) }); }
    catch (error) { results.push({ name, passed: false, error: String(error.message).slice(0, 180), ms: Math.round(performance.now() - start) }); }
    console.log(name + (results.at(-1).passed ? ' passed' : ' failed'));
  }
  app.whenReady().then(async () => {
    const desktopOnly = process.argv.includes('--desktop-only');
    ipcMain.emit('fluffy:agent:show');
    const win = await until(() => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Scold' && !w.webContents.isLoading()));
    const dom = code => win.webContents.executeJavaScript(code, true);
    if (!desktopOnly && !voiceOnly && !browserOnly) await check('workspace menu opens and closes', async () => {
      await act(win, 'Button', 'Open workspace menu');
      await until(() => dom(`document.querySelector('#sidebar-toggle').getAttribute('aria-expanded') === 'true'`), 8000);
      await act(win, 'Button', 'Close workspace menu');
      await until(() => dom(`document.querySelector('#sidebar-toggle').getAttribute('aria-expanded') === 'false'`), 8000);
    });
    async function enter(prompt, count) {
      if (count == null) count = 1 + await dom("document.querySelectorAll('#agent-thread > [data-role=user]').length");
      await act(win, 'Edit', 'Message Fluffy', prompt);
      await until(() => dom(`document.querySelector('#agent-input').value.length > 0`), 8000);
      await act(win, 'Button', 'Send message');
      await until(() => dom(`document.querySelectorAll('#agent-thread > [data-role="user"]').length >= ${count}`), 8000);
    }
    async function submit(prompt, count, approveLocalFixture = false) {
      await enter(prompt, count);
      if (approveLocalFixture) {
        await until(async () => {
          await dom("(() => { const p = [...document.querySelectorAll('.observation-preview')].find(x => x.textContent.includes('Window Browser Check')); const b = p && [...p.querySelectorAll('button')].find(x => x.textContent === 'Send content and continue'); b?.click(); })()");
          return dom("(() => { const a = [...document.querySelectorAll('#agent-thread > [data-role=assistant]')].at(-1); return a && !/Thinking…|Running locally…/.test(a.textContent) && !isSubmittingTask && !activeAgentRun && !activeScreenTask; })()");
        }, 90000);
        return;
      }
      await until(() => dom(`(() => { const a = [...document.querySelectorAll('#agent-thread > [data-role="assistant"]')].at(-1); return a && !/Thinking…|Running locally…/.test(a.textContent) && !isSubmittingTask && !activeAgentRun && !activeScreenTask; })()`));
    }
    if (!desktopOnly && !voiceOnly && !browserOnly) await check('live Groq chat through Windows composer', async () => {
      await submit('Reply with exactly SCOLD_READY.', 1);
      if (!await dom(`document.querySelector('#agent-thread > [data-role="assistant"]')?.textContent.includes('SCOLD_READY')`)) throw new Error('The chat response did not contain the requested marker.');
    });
    if (!desktopOnly && !voiceOnly && !browserOnly) await check('live document task through Windows composer', async () => {
      await delay(35000);
      await submit('Create an editable document titled Window Smoke Notes with three short bullets about a morning routine.', 2);
      if (!await dom(`Boolean(document.querySelector('.artifact-card'))`)) throw new Error('No editable artifact appeared.');
    });
    if (voiceOnly) await check('synthetic voice stop and redirect in the live interface', async () => {
      await dom('toggleVoiceConversation()');
      const id = await dom('conversationVoice.id');
      const speak = text => win.webContents.send('fluffy:voice:event', { id, type: 'final', text });
      try {
        speak('Prepare a detailed outline of a community garden proposal.');
        await until(() => dom('Boolean(activeAgentRun || isSubmittingTask)'), 15000);
        speak('Stop the task');
        await until(() => dom('!activeAgentRun && !isSubmittingTask'), 15000);
        await delay(35000);
        speak('Prepare a short note about gardens.');
        await until(() => dom('Boolean(activeAgentRun || isSubmittingTask)'), 15000);
        speak('Instead reply with exactly SCOLD_VOICE_REDIRECTED.');
        await until(() => dom("document.querySelector('#agent-thread > [data-role=assistant]:last-child')?.textContent.includes('SCOLD_VOICE_REDIRECTED') && !activeAgentRun && !isSubmittingTask"), 45000);
      } finally { await dom('stopVoiceConversation()'); }
    });
    if (!desktopOnly && !voiceOnly && (browserOnly || process.argv.includes('--extended'))) await check('live managed browser task', async () => {
      const server = http.createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<!doctype html><title>Scold local fixture</title><h1>Window Browser Check</h1>');
      });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      try {
        if (!browserOnly) await delay(35000);
        await submit('Use the managed Chrome browser to navigate to http://127.0.0.1:' +
          server.address().port + '/ and read the page heading.', undefined, true);
        if (!await dom("(() => { const a = [...document.querySelectorAll('#agent-thread > [data-role=assistant]')].at(-1); return a?.textContent.includes('Page heading: Window Browser Check') && !a.textContent.includes('Error invoking remote method'); })()"))
          throw new Error('Scold did not complete the local browser heading task cleanly.');
      } finally { await new Promise(resolve => server.close(resolve)); }
    });
    if (!desktopOnly && !voiceOnly && !browserOnly && process.argv.includes('--extended')) await check('stop during planning and send a follow-up', async () => {
      await delay(35000);
      await dom("(() => { window.__scoldStopSeen = false; const observer = new MutationObserver(() => { const b = [...document.querySelectorAll('#agent-thread button')].find(x => x.textContent === 'Stop task'); if (b) { observer.disconnect(); window.__scoldStopSeen = true; b.click(); } }); observer.observe(document.querySelector('#agent-thread'), { childList: true, subtree: true }); })()");
      await enter('Prepare a detailed outline of a community garden proposal.');
      await until(() => dom("window.__scoldStopSeen && !isSubmittingTask && !activeAgentRun"), 15000);
      await delay(35000);
      await submit('Reply with exactly SCOLD_RESUMED.');
      if (!await dom("document.querySelector('#agent-thread > [data-role=assistant]:last-child')?.textContent.includes('SCOLD_RESUMED')"))
        throw new Error('The follow-up did not complete after stopping.');
    });
    if (!voiceOnly && !browserOnly && (process.argv.includes('--desktop') || desktopOnly)) await check(
      process.argv.includes('--inspect-desktop') ? 'inspect disposable window capture' : 'live desktop task in a disposable window', async () => {
      const fixture = new BrowserWindow({ title: 'Scold Test Workspace', width: 440, height: 260, x: 30, y: 80,
        show: false, webPreferences: { contextIsolation: true, sandbox: true } });
      try {
        const html = '<!doctype html><title>Scold Test Workspace</title><h1>Task fixture</h1><p id="status">Ready</p><button id="run" onclick="document.querySelector(\'#status\').textContent=\'Completed\'">Run sample</button>';
        await fixture.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
        fixture.show();
        await dom(`(() => { const method = document.querySelector('#task-method'); method.value = 'screen'; method.dispatchEvent(new Event('change')); })()`);
        await until(() => dom(`[...document.querySelector('#screen-window-select').options].some(o => o.text.includes('Scold Test Workspace'))`), 15000);
        await dom(`(() => { const select = document.querySelector('#screen-window-select'); select.value = [...select.options].find(o => o.text.includes('Scold Test Workspace')).value; })()`);
        if (process.argv.includes('--inspect-desktop')) {
          const capture = await dom("window.fluffy.captureDesktopWindow(document.querySelector('#screen-window-select').value)");
          fs.writeFileSync(path.join(work, 'fixture-preview.jpg'), Buffer.from(String(capture.image).split(',')[1], 'base64'));
          const fixtureHandle = String(capture.sourceId).match(/^window:(\d+):/)?.[1];
          const started = performance.now();
          const direct = fixtureHandle ? (await helper(['--elements-window', fixtureHandle, '10000', '10000']))
            .split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)) : [];
          console.log(JSON.stringify({ width: capture.width, height: capture.height,
            capturedCount: capture.elements.length, capturedLabels: capture.elements.map(e => ({ id: e.id, role: e.role, name: e.name })),
            directCount: direct.length, directMs: Math.round(performance.now() - started),
            labels: direct.filter(e => /Run sample|Task fixture|Ready|Scold Test Workspace/i.test(e.name)) }, null, 2));
          await dom('window.fluffy.discardDesktopPreview(' + JSON.stringify(capture.captureId) + ')');
          return;
        }
        await enter('In the selected Windows app, click the Run sample button and verify the status changes to Completed.');
        // The desktop route requires an explicit target selection and start.
        // Only select this disposable fixture in the automated test.
        await until(() => dom("[...document.querySelectorAll('#agent-thread button')].some(b => b.textContent === 'Start desktop task')"), 20000);
        await dom("(() => { const select = document.querySelector('#screen-window-select'); const option = [...select.options].find(o => o.text.includes('Scold Test Workspace')); const start = [...document.querySelectorAll('#agent-thread button')].find(b => b.textContent === 'Start desktop task'); if (!option || !start) throw Error('Fixture target unavailable'); select.value = option.value; document.querySelector('#background-window-control').checked = false; start.click(); })()");
        for (let round = 0; round < 4; round++) {
          if (await dom('Boolean(activeScreenTask?.paused)')) {
            const reason = await dom("document.querySelector('#agent-thread > [data-role=assistant]:last-child')?.textContent.slice(0, 180) || 'No explanation'");
            throw new Error('Scold paused the desktop task: ' + reason);
          }
          const state = await until(() => dom(`(() => { if (activeScreenTask?.paused) return 'paused'; const p = document.querySelector('.screen-preview-controls'); if (p && [...p.querySelectorAll('button')].some(b => b.textContent === 'Share preview and continue')) return 'preview'; return !activeScreenTask && !isSubmittingTask && !activeAgentRun ? 'done' : ''; })()`), 45000);
          if (state === 'done') break;
          if (state === 'paused') {
            const reason = await dom("document.querySelector('#agent-thread > [data-role=assistant]:last-child')?.textContent.slice(0, 180) || 'No explanation'");
            throw new Error('Scold paused the desktop task: ' + reason);
          }
          const correctTarget = await dom(`Boolean(document.querySelector('.screen-preview-image[alt="Preview of Scold Test Workspace"]'))`);
          if (!correctTarget) throw new Error('The preview did not match the disposable fixture.');
          console.log('Sharing disposable window preview ' + (round + 1));
          await delay(35000);
          await dom(`(() => { const button = [...document.querySelectorAll('.screen-preview-controls button')].find(b => b.textContent === 'Share preview and continue'); button?.click(); })()`);
          await delay(500);
        }
        if (await fixture.webContents.executeJavaScript(`document.querySelector('#status').textContent`) !== 'Completed') {
          const detail = await dom("document.querySelector('#agent-thread > [data-role=assistant]:last-child')?.textContent.slice(-250) || 'No assistant result'");
          throw new Error('The fixture button was not activated. ' + detail);
        }
        await until(() => dom(`!activeScreenTask && !isSubmittingTask && !activeAgentRun`), 45000);
      } finally { if (!fixture.isDestroyed()) fixture.destroy(); }
    });
    const reportName = browserOnly ? 'live-window-smoke-browser.json' : voiceOnly ? 'live-window-smoke-voice.json'
      : desktopOnly ? 'live-window-smoke-desktop.json'
      : process.argv.includes('--extended') ? 'live-window-smoke-extended.json'
      : 'live-window-smoke.json';
    const report = path.join(work, reportName);
    fs.writeFileSync(report, JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
    // Remove the copied encrypted credential after the test. Other test data stays in the isolated profile.
    removeTestKey();
    app.once('will-quit', () => app.exit(results.every(item => item.passed) ? 0 : 1));
    app.quit();
  }).catch(error => {
    console.error('Live window smoke failed:', String(error.message).slice(0, 180));
    removeTestKey();
    app.exit(1);
  });
}
