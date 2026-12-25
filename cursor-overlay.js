'use strict';
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
function createCursorOverlay({ BrowserWindow, screen, app, enabled }) {
  let window = null, timer;
  function hide() { clearTimeout(timer); if (window && !window.isDestroyed()) window.hide(); }
  async function show(payload, actions) {
    if (!enabled()) return hide();
    const action = actions.find(a => Number.isFinite(a.x) && Number.isFinite(a.y)) || actions[0];
    if (!action) return;
    let point;
    if (!Number.isFinite(action.x) || !Number.isFinite(action.y)) {
      point = screen.getCursorScreenPoint();
    } else if (payload.fullDesktop) {
      const display = screen.getAllDisplays().find(d => String(d.id) === String(payload.displayId));
      if (!display) return;
      point = { x: display.bounds.x + (action.x ?? payload.width / 2) / payload.width * display.bounds.width,
        y: display.bounds.y + (action.y ?? payload.height / 2) / payload.height * display.bounds.height };
    } else {
      const handle = String(payload.sourceId || '').match(/^window:(\d+):/)?.[1];
      if (!handle) return;
      const executable = app.isPackaged ? path.join(process.resourcesPath, 'FluffyDesktop.exe') : path.join(__dirname, 'native', 'FluffyDesktop.exe');
      try {
        const { stdout } = await exec(executable, ['--bounds', handle], { windowsHide: true, timeout: 1000 });
        const b = JSON.parse(stdout);
        point = screen.screenToDipPoint({ x: Math.round(b.left + (action.x ?? payload.width / 2) / payload.width * b.width),
          y: Math.round(b.top + (action.y ?? payload.height / 2) / payload.height * b.height) });
      } catch { return; }
    }
    if (!window || window.isDestroyed()) {
      window = new BrowserWindow({ width: 180, height: 85, transparent: true, frame: false, show: false,
        focusable: false, skipTaskbar: true, alwaysOnTop: true, resizable: false,
        webPreferences: { preload: path.join(__dirname, 'overlay-preload.js'), contextIsolation: true, nodeIntegration: false } });
      window.setIgnoreMouseEvents(true); await window.loadFile(path.join(__dirname, 'overlay.html'));
    }
    const display = screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) });
    const x = Math.max(display.bounds.x, Math.min(display.bounds.x + display.bounds.width - 180, Math.round(point.x) - 18));
    const y = Math.max(display.bounds.y, Math.min(display.bounds.y + display.bounds.height - 85, Math.round(point.y) - 18));
    window.setBounds({ x, y, width: 180, height: 85 });
    window.webContents.send('overlay:show', { x: point.x - x, y: point.y - y, label: action.type.replaceAll('_', ' ') });
    window.showInactive(); clearTimeout(timer); timer = setTimeout(hide, 1300);
  }
  return { show, hide, getWindow: () => window };
}
module.exports = { createCursorOverlay };
