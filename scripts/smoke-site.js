'use strict';
// Run with node scripts/smoke-site.js.
const path = require('node:path');
if (!process.versions.electron) {
  const result = require('node:child_process').spawnSync(require('electron'), [__filename], {
    encoding: 'utf8', timeout: 30000, windowsHide: true
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.status === 0 && result.stdout.includes('SCOLD_SITE_OK') ? 0 : 1;
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', path.join(require('node:os').tmpdir(), 'scold-site-smoke-' + process.pid));
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 1200, height: 800,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } });
    const errors = [];
    win.webContents.on('did-fail-load', (_event, code, description) => errors.push(description + ' ' + code));
    await win.loadFile(process.argv[2] || path.join(__dirname, '..', 'docs', 'site', 'index.html'));
    const result = await win.webContents.executeJavaScript(`(async () => {
      await Promise.all([...document.images].map(img => img.decode().catch(() => {})));
      const click = selector => { const el = document.querySelector(selector); if (!el) return false; el.click(); return true; };
      const images = [...document.images].every(img => img.naturalWidth > 0);
      const cloudSrc = document.querySelector('#companion-image').getAttribute('src');
      const cloud = cloudSrc === 'cloud.gif' || cloudSrc.startsWith('data:image/gif;base64,');
      click('[data-demo-tab="youtube"]');
      const demo = document.querySelector('[data-demo-tab="youtube"]').getAttribute('aria-selected') === 'true';
      click('[data-mode="drive"]');
      const mode = document.querySelector('#mode-caption').textContent.includes('Review');
      click('[data-mood="mood-thinking"]');
      const mood = document.querySelector('#companion').classList.contains('mood-thinking');
      const brand = document.querySelector('.brand-lockup #companion') &&
        document.querySelectorAll('#companion').length === 1 &&
        getComputedStyle(document.querySelector('#companion')).position === 'relative';
      click('#open');
      const chat = !document.querySelector('#companion-chat').classList.contains('hidden');
      click('#close-chat');
      click('[data-uc="1"]');
      const use = document.querySelector('#uc-voice-prompt').textContent.includes('workbook');
      click('[data-install-tab="clone"]');
      const install = document.querySelector('#install-code').textContent.includes('npm ci');
      click('.faq-btn');
      return { images, cloud, demo, mode, mood, brand, chat, use, install };
    })()`);
    if (!Object.values(result).every(Boolean) || errors.length) throw Error(JSON.stringify({ result, errors }));
    win.setSize(500, 700);
    const mobile = await win.webContents.executeJavaScript(`(() => {
      const btn = document.querySelector('#mobile-menu-btn'); btn.click();
      return btn.getAttribute('aria-expanded') === 'true' && !document.querySelector('#mobile-menu').classList.contains('hidden');
    })()`);
    if (!mobile) throw Error('Mobile navigation failed');
    console.log('SCOLD_SITE_OK ' + JSON.stringify({ ...result, mobile }));
    app.quit();
  }).catch(error => { console.error(error); app.exit(1); });
}
