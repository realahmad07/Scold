'use strict';
// Exercise the source Electron UI with a temporary profile and no model requests.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-ui-smoke-'));
  try {
    const child = spawnSync(require('electron'), [__filename, '--profile=' + profile], {
      encoding: 'utf8', timeout: 60000, windowsHide: true
    });
    if (child.error || child.status !== 0) {
      process.stderr.write(child.stderr || String(child.error || 'Electron UI smoke test failed.'));
      process.exitCode = 1;
    } else {
      const result = child.stdout.split(/\r?\n/).find(line => line.startsWith('SCOLD_UI_RESULT '));
      if (!result) { console.error('No UI test result received.'); process.exitCode = 1; }
      else console.log(result);
    }
  } finally {
    const target = path.resolve(profile);
    if (path.dirname(target) === path.resolve(os.tmpdir()) && path.basename(target).startsWith('scold-ui-smoke-'))
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
} else {
  const { app, BrowserWindow, globalShortcut, ipcMain } = require('electron');
  const profile = process.argv.find(arg => arg.startsWith('--profile='))?.slice(10);
  if (!profile || !path.isAbsolute(profile)) app.exit(1);
  else {
    app.setPath('userData', profile);
    app.on('browser-window-created', (_event, window) => {
      window.hide(); window.show = () => {}; window.showInactive = () => {};
      window.webContents.setBackgroundThrottling(false);
    });
    globalShortcut.register = () => false;
    require('../main');
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    app.whenReady().then(async () => {
      ipcMain.emit('fluffy:agent:show');
      let window;
      for (let i = 0; i < 150 && !window; i++) {
        window = BrowserWindow.getAllWindows().find(item => item.getTitle() === 'Scold' && !item.webContents.isLoading());
        if (!window) await delay(100);
      }
      if (!window) throw Error('Scold window did not load.');
      const dom = code => window.webContents.executeJavaScript(code);
      const capture = async name => {
        const dir = process.env.SCOLD_UI_PREVIEW_DIR;
        if (!dir) return;
        fs.mkdirSync(dir, { recursive: true });
        const image = await window.webContents.capturePage();
        fs.writeFileSync(path.join(dir, name + '.png'), image.toPNG());
      };
      window.setBounds({ x: -12000, y: -12000, width: 1050, height: 740 });
      BrowserWindow.prototype.showInactive.call(window);
      await delay(700);
      const wide = await dom(`(() => ({
        width: innerWidth, wide: matchMedia('(min-width: 851px)').matches,
        sidebar: document.querySelector('#sidebar-toggle').getAttribute('aria-expanded'),
        sidebarWidth: document.querySelector('#sidebar').getBoundingClientRect().width,
        sidebarOpacity: getComputedStyle(document.querySelector('#sidebar')).opacity,
        sidebarPosition: getComputedStyle(document.querySelector('#sidebar')).position,
        heading: document.querySelector('#welcome-panel h1').textContent,
        composer: !!document.querySelector('#agent-input'),
        companion: document.querySelector('.welcome-orb img').getAttribute('src')
      }))()`);
      await capture('expanded');
      window.setBounds({ x: -12000, y: -12000, width: 500, height: 680 }); await delay(700);
      const compact = await dom(`(() => {
        const toggle = document.querySelector('#sidebar-toggle');
        const collapsed = toggle.getAttribute('aria-expanded');
        toggle.click();
        const opened = toggle.getAttribute('aria-expanded');
        toggle.click();
        return { collapsed, opened, closed: toggle.getAttribute('aria-expanded') };
      })()`);
      await capture('compact');
      await dom("document.querySelector('#scope-window').click()");
      await delay(1200);
      const windowScope = await dom(`(() => ({
        pressed: document.querySelector('#scope-window').getAttribute('aria-pressed'),
        visible: !document.querySelector('#screen-panel').hidden,
        method: document.querySelector('#task-method').value,
        invalid: [...document.querySelector('#screen-window-select').options].some(o => o.value.startsWith('screen:'))
      }))()`);
      await dom("document.querySelector('#scope-display').click()");
      await delay(1200);
      const displayScope = await dom(`(() => ({
        pressed: document.querySelector('#scope-display').getAttribute('aria-pressed'),
        invalid: [...document.querySelector('#screen-window-select').options].some(o => o.value && !o.value.startsWith('screen:'))
      }))()`);
      await dom("document.querySelector('#screen-panel-close').click()");
      const closed = await dom("document.querySelector('#screen-panel').hidden && document.querySelector('#task-method').value === 'tools'");
      const connectors = await dom(`(async () => {
        document.querySelector('#connectors-open').click();
        const dialog = document.querySelector('#connectors-dialog');
        const opened = dialog.open && dialog.contains(document.querySelector('#connector-form'));
        document.querySelector('#connectors-close').click();
        return { opened, closed: !dialog.open };
      })()`);
      if (wide.sidebar !== 'true' || wide.sidebarWidth < 200 || wide.sidebarOpacity !== '1' || !wide.composer || wide.companion !== 'assets/fluffy-icon.png' ||
        compact.collapsed !== 'false' || compact.opened !== 'true' || compact.closed !== 'false' ||
        windowScope.pressed !== 'true' || !windowScope.visible || windowScope.method !== 'screen' || windowScope.invalid ||
        displayScope.pressed !== 'true' || displayScope.invalid || !closed || !connectors.opened || !connectors.closed)
        throw Error('Workspace controls did not match expectations. ' + JSON.stringify({ wide, compact, windowScope, displayScope, closed, connectors }));
      console.log('SCOLD_UI_RESULT ' + JSON.stringify({ wide, compact, windowScope, displayScope, closed, connectors }));
      app.quit();
    }).catch(error => { console.error(error.message); app.exit(1); });
  }
}
