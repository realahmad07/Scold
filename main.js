const { app, BrowserWindow, globalShortcut, ipcMain, safeStorage, shell, Tray, nativeImage, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { presets, providerConfig, requestModel } = require('./model-client');
const { stopWindowsVoice } = require('./voice');
const registerDesktop = require('./desktop');

let agentWindow = null;
let companionWindow = null;
let tray = null;
let quitting = false;
let expanded = false;
const instance = app.requestSingleInstanceLock();
const dataPath = name => path.join(app.getPath('userData'), name);
const secretPath = provider => dataPath('provider-' + provider + '.bin');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(dataPath('settings.json'), 'utf8')); }
  catch { return { provider: 'openai', apiMode: 'responses', apiBase: presets.openai.base, model: presets.openai.model, personality: 'adaptive', speakReplies: false }; }
}
function writeSettings(settings) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(dataPath('settings.json'), JSON.stringify(settings, null, 2));
}
async function modelKey(settings) {
  const { provider } = providerConfig(settings);
  if (provider === 'local') return '';
  if (!fs.existsSync(secretPath(provider))) throw new Error('Add an API key for the selected provider in Settings.');
  return (await safeStorage.decryptStringAsync(fs.readFileSync(secretPath(provider)))).result;
}
function compactBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(480, area.width - 24), height = Math.min(560, area.height - 24);
  return { width, height, x: Math.max(area.x, area.x + area.width - width - 182), y: Math.max(area.y, area.y + area.height - height - 18) };
}
function createAgentWindow() {
  expanded = false;
  agentWindow = new BrowserWindow({
    ...compactBounds(), minWidth: 420, minHeight: 420, alwaysOnTop: true,
    title: 'Fluffy Scold', backgroundColor: '#f8f7ff', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  agentWindow.setAlwaysOnTop(true, 'floating');
  agentWindow.loadFile(path.join(__dirname, 'index.html'));
  agentWindow.once('ready-to-show', () => agentWindow?.show());
  agentWindow.on('close', event => {
    stopWindowsVoice();
    if (!quitting) { event.preventDefault(); agentWindow.hide(); }
  });
  agentWindow.on('closed', () => { agentWindow = null; });
}
function showAgent(voice = false) {
  const show = () => {
    if (!agentWindow) return;
    if (agentWindow.isMinimized()) agentWindow.restore();
    agentWindow.show(); agentWindow.focus();
    agentWindow.webContents.send(voice ? 'fluffy:voice:shortcut' : 'fluffy:agent:focus');
  };
  if (!agentWindow) { createAgentWindow(); agentWindow.webContents.once('did-finish-load', show); }
  else if (agentWindow.webContents.isLoading()) agentWindow.webContents.once('did-finish-load', show);
  else show();
}
function createCompanion() {
  if (companionWindow && !companionWindow.isDestroyed()) { companionWindow.showInactive(); return; }
  const area = screen.getPrimaryDisplay().workArea;
  companionWindow = new BrowserWindow({
    width: 154, height: 184, x: area.x + area.width - 174, y: area.y + area.height - 204,
    frame: false, transparent: true, backgroundColor: '#00000000', alwaysOnTop: true,
    skipTaskbar: true, resizable: false, movable: true, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  companionWindow.setAlwaysOnTop(true, 'floating');
  companionWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  companionWindow.loadFile(path.join(__dirname, 'companion.html'));
  companionWindow.on('closed', () => { companionWindow = null; });
}
function createTray() {
  const image = app.isPackaged ? path.join(process.resourcesPath, 'fluffy-tray.png') : path.join(__dirname, 'assets', 'fluffy-tray.png');
  tray = new Tray(nativeImage.createFromPath(image));
  tray.setToolTip('Fluffy Scold desktop agent');
  tray.setContextMenu(require('electron').Menu.buildFromTemplate([
    { label: 'Open agent', click: () => showAgent() },
    { label: 'Voice typing', click: () => showAgent(true) },
    { label: 'Show cloud', click: createCompanion },
    { type: 'separator' },
    { label: 'Quit Fluffy Scold', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', () => showAgent());
}
ipcMain.handle('fluffy:window:expand', (_event, value) => {
  if (!agentWindow || expanded === !!value) return;
  expanded = !!value;
  if (expanded) { agentWindow.setMinimumSize(600, 500); agentWindow.setSize(820, 740); agentWindow.center(); }
  else { agentWindow.setMinimumSize(420, 420); agentWindow.setBounds(compactBounds()); }
});
ipcMain.on('fluffy:agent:show', () => showAgent());
ipcMain.on('fluffy:mascot:open', () => showAgent());
ipcMain.on('fluffy:mascot:hide', () => companionWindow?.hide());
ipcMain.on('fluffy:mascot:state', (_event, state) => {
  if (companionWindow && !companionWindow.isDestroyed()) companionWindow.webContents.send('fluffy:mascot:state', state);
});
ipcMain.handle('fluffy:settings:get', () => {
  const settings = readSettings();
  return { ...settings, providers: presets, configuredProviders: Object.keys(presets).filter(id => id !== 'local' && fs.existsSync(secretPath(id))) };
});
ipcMain.handle('fluffy:settings:save', async (_event, values) => {
  const current = readSettings();
  const provider = Object.hasOwn(presets, values.provider) ? values.provider : 'openai';
  const preset = presets[provider];
  const next = { ...current, provider, apiBase: String(values.apiBase || preset.base).trim().replace(/\/+$/, ''), apiMode: values.apiMode === 'chat-completions' ? 'chat-completions' : preset.mode, model: String(values.model || preset.model).trim(), personality: ['adaptive', 'encouraging', 'playful', 'focused'].includes(values.personality) ? values.personality : 'adaptive', speakReplies: values.speakReplies === true };
  if (values.apiKey && provider !== 'local') {
    const encrypted = await safeStorage.encryptStringAsync(String(values.apiKey).trim());
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(secretPath(provider), encrypted);
  }
  writeSettings(next);
  return { saved: true };
});
ipcMain.handle('fluffy:chat:ask', async (_event, payload) => {
  const settings = readSettings();
  const prompt = String(payload?.prompt || '').trim().slice(0, 16000);
  if (!prompt) throw new Error('Enter a request first.');
  const tone = settings.personality || 'adaptive';
  const instructions = 'You are Fluffy Scold, a general-purpose desktop assistant. Help with the user request. Be concise, accurate, and clear about what you have actually done. Personality: ' + tone + '.';
  const history = (Array.isArray(payload?.history) ? payload.history : []).slice(-12).map(item => ({ role: item.role === 'assistant' ? 'assistant' : 'user', content: String(item.content || '').slice(0, 4000) }));
  return requestModel(settings, await modelKey(settings), instructions, [...history, { role: 'user', content: prompt }]);
});
registerDesktop({ readSettings, modelKey });

if (!instance) app.quit();
else {
  app.on('second-instance', () => showAgent());
  app.whenReady().then(() => {
    createTray(); createCompanion();
    globalShortcut.register('Control+Shift+Space', () => showAgent());
    globalShortcut.register('Control+Shift+D', () => showAgent(true));
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { stopWindowsVoice(); globalShortcut.unregisterAll(); tray?.destroy(); });
  app.on('window-all-closed', () => {});
}

