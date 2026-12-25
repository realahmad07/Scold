'use strict';
// Runs one phase of the fresh-profile smoke test inside Electron.
const { app, BrowserWindow, globalShortcut, ipcMain } = require('electron');
const path = require('node:path');
const profile = process.argv.find(arg => arg.startsWith('--profile='))?.slice(10);
const phase = process.argv.find(arg => arg.startsWith('--phase='))?.slice(8);
if (!profile || !path.isAbsolute(profile) || !['first', 'restart'].includes(phase)) app.exit(1);
else {
  app.setPath('userData', profile);
  // Keep the test window out of the user's desktop and avoid registering shortcuts.
  app.on('browser-window-created', (_event, window) => {
    window.hide(); window.show = () => {}; window.showInactive = () => {};
  });
  globalShortcut.register = () => false;
  require('../main');
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  app.whenReady().then(async () => {
    ipcMain.emit('fluffy:agent:show');
    const deadline = Date.now() + 30000;
    let window;
    while (Date.now() < deadline) {
      window = BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Scold' && !w.webContents.isLoading());
      if (window) break;
      await delay(100);
    }
    if (!window) throw Error('Scold window did not load.');
    const result = await window.webContents.executeJavaScript(`(async () => {
      const settings = await window.fluffy.getSettings();
      const before = window.fluffy.chatStore('getConversation', 'smoke-profile');
      if (${JSON.stringify(phase)} === 'first') {
        window.fluffy.chatStore('setConversation', 'smoke-profile', [{role:'user',content:'Profile smoke fixture'}]);
      }
      const after = window.fluffy.chatStore('getConversation', 'smoke-profile');
      return { provider: settings.provider, configuredProviders: settings.configuredProviders.length,
        setupHintVisible: !document.querySelector('#setup-hint').hidden,
        before: before?.[0]?.content || null, after: after?.[0]?.content || null };
    })()`);
    if (result.provider !== 'groq' || result.configuredProviders !== 0 || !result.setupHintVisible ||
      result.after !== 'Profile smoke fixture' || (phase === 'first' ? result.before !== null : result.before !== 'Profile smoke fixture'))
      throw Error('Fresh profile state did not match expectations.');
    console.log('SCOLD_PROFILE_RESULT ' + JSON.stringify({ phase, ...result }));
    app.quit();
  }).catch(error => { console.error(String(error.message).slice(0, 180)); app.exit(1); });
}
