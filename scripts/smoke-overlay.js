'use strict';
const { app, BrowserWindow, screen } = require('electron');
const assert = require('node:assert/strict');
const { createCursorOverlay } = require('../cursor-overlay');
app.whenReady().then(async () => {
  const overlay = createCursorOverlay({ app, BrowserWindow, screen, enabled: () => true });
  try {
    const display = screen.getPrimaryDisplay();
    await overlay.show({ fullDesktop: true, displayId: display.id, width: 1000, height: 800 },
      [{ type: 'click', x: 30, y: 30 }]);
    const win = overlay.getWindow();
    assert.ok(win?.isVisible());
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(await win.webContents.executeJavaScript("document.querySelector('#label').textContent"), 'click');
    overlay.hide(); assert.equal(win.isVisible(), false);
    console.log('Cursor overlay smoke passed.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { overlay.getWindow()?.destroy(); app.quit(); }
});
