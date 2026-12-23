const { app, BrowserWindow, globalShortcut, ipcMain, safeStorage, shell, Tray, nativeImage, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { presets, providerConfig } = require('./model-client');
const { stopWindowsVoice } = require('./voice');
const registerDesktop = require('./desktop');
const { registerBrowser } = require('./browser');
const { registerDocuments, getChosenFolder } = require('./documents');
const { registerArtifacts } = require('./artifacts');
const { registerPlanner } = require('./planner');
const { registerWorkspace } = require('./workspace');
const { registerOffice } = require('./office');
const { sizes, appearanceSettings, readAppearance, updateImage, registerCompanionConfig } = require('./companion-config');

let agentWindow = null;
let companionWindow = null;
let tray = null;
let quitting = false;
const instance = app.requestSingleInstanceLock();
const dataPath = name => path.join(app.getPath('userData'), name);
const secretPath = provider => dataPath('provider-' + provider + '.bin');

function readSettings() {
  try {
    const settings = JSON.parse(fs.readFileSync(dataPath('settings.json'), 'utf8'));
    // Gemini 2.5 Flash/Pro reached retirement; move the old bundled default forward.
    if (settings.provider === 'gemini' && ['gemini-2.5-flash', 'gemini-2.5-pro'].includes(settings.model)) {
      settings.model = presets.gemini.model;
      try { writeSettings(settings); } catch {}
    }
    return settings;
  } catch {
    return { provider: 'openai', apiMode: 'responses', apiBase: presets.openai.base, model: presets.openai.model, personality: 'adaptive', speakReplies: false };
  }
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
  const width = Math.min(530, area.width - 32), height = Math.min(700, area.height - 32);
  return {
    width, height,
    x: Math.max(area.x + 16, area.x + area.width - width - 164),
    y: Math.max(area.y + 16, area.y + area.height - height - 18)
  };
}
function createAgentWindow() {
  agentWindow = new BrowserWindow({
    ...compactBounds(),
    minWidth: 420, minHeight: 500,
    frame: false, transparent: true, backgroundColor: '#00000000',
    hasShadow: true, roundedCorners: true, resizable: true, movable: true,
    alwaysOnTop: true, skipTaskbar: false, title: 'Fluffy Scold',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  const publishWindowState = () => {
    if (!agentWindow || agentWindow.isDestroyed()) return;
    agentWindow.webContents.send('fluffy:window:state', {
      maximized: agentWindow.isMaximized()
    });
  };
  agentWindow.on('maximize', publishWindowState);
  agentWindow.on('unmaximize', publishWindowState);
  agentWindow.on('restore', publishWindowState);
  agentWindow.setAlwaysOnTop(true, 'floating');
  agentWindow.loadFile(path.join(__dirname, 'index.html'));
  agentWindow.once('ready-to-show', () => {
    publishWindowState();
    agentWindow?.show();
  });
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
  const settings = readSettings(), bounds = companionBounds(settings.companionPosition, appearanceSettings(settings.companionAppearance).size);
  companionWindow = new BrowserWindow({
    ...bounds,
    frame: false, transparent: true, backgroundColor: '#00000000', alwaysOnTop: true,
    skipTaskbar: true, resizable: false, movable: true, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  companionWindow.setAlwaysOnTop(true, 'floating');
  companionWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  companionWindow.loadFile(path.join(__dirname, 'companion.html'));
  companionWindow.on('moved', () => {
    if (!companionWindow || companionWindow.isDestroyed()) return;
    const { x, y } = companionWindow.getBounds();
    try { writeSettings({ ...readSettings(), companionPosition: { x, y } }); } catch {}
  });
  companionWindow.on('closed', () => { companionWindow = null; });
}
function companionBounds(position, size) {
  const dimensions = sizes[size] || sizes.normal, primary = screen.getPrimaryDisplay().workArea;
  const hasPosition = Number.isInteger(position?.x) && Number.isInteger(position?.y);
  const point = hasPosition ? position : { x: primary.x + primary.width - dimensions.width - 20, y: primary.y + primary.height - dimensions.height - 20 };
  const area = screen.getDisplayNearestPoint(point).workArea;
  return {
    ...dimensions,
    x: Math.max(area.x, Math.min(point.x, area.x + area.width - dimensions.width)),
    y: Math.max(area.y, Math.min(point.y, area.y + area.height - dimensions.height))
  };
}
function updateCompanion(settings) {
  if (!companionWindow || companionWindow.isDestroyed()) return;
  const appearance = readAppearance(settings), { x, y } = companionWindow.getBounds();
  companionWindow.setBounds(companionBounds({ x, y }, appearance.size));
  companionWindow.webContents.send('fluffy:companion:appearance', appearance);
}
function createTray() {
  const image = app.isPackaged ? path.join(process.resourcesPath, 'fluffy-tray.png') : path.join(__dirname, 'assets', 'fluffy-tray.png');
  tray = new Tray(nativeImage.createFromPath(image));
  tray.setToolTip('Fluffy Scold desktop agent');
  tray.setContextMenu(require('electron').Menu.buildFromTemplate([
    { label: 'Open agent', click: () => showAgent() },
    { label: 'Voice typing', click: () => showAgent(true) },
    { label: 'Stop current task', click: () => agentWindow?.webContents.send('fluffy:agent:stop') },
    { label: 'Show cloud', click: createCompanion },
    { type: 'separator' },
    { label: 'Quit Fluffy Scold', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', () => showAgent());
}
ipcMain.handle('fluffy:window:toggle-maximize', () => {
  if (!agentWindow || agentWindow.isDestroyed()) return { maximized: false };
  if (agentWindow.isMaximized()) agentWindow.unmaximize();
  else agentWindow.maximize();
  return { maximized: agentWindow.isMaximized() };
});
ipcMain.handle('fluffy:window:state:get', () => ({
  maximized: !!agentWindow && !agentWindow.isDestroyed() && agentWindow.isMaximized()
}));
ipcMain.handle('fluffy:window:minimize', () => {
  if (agentWindow && !agentWindow.isDestroyed()) agentWindow.minimize();
});
ipcMain.handle('fluffy:window:hide', () => {
  stopWindowsVoice();
  if (agentWindow && !agentWindow.isDestroyed()) agentWindow.hide();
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
  const previousAppearance = appearanceSettings(current.companionAppearance);
  next.companionAppearance = appearanceSettings({
    ...previousAppearance, ...values.companionAppearance, customImage: previousAppearance.customImage
  });
  if (values.companionImage !== undefined) {
    updateImage(values.companionImage);
    next.companionAppearance.customImage = values.companionImage !== null;
  }
  if (values.apiKey && provider !== 'local') {
    const encrypted = await safeStorage.encryptStringAsync(String(values.apiKey).trim());
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(secretPath(provider), encrypted);
  }
  writeSettings(next);
  updateCompanion(next);
  return { saved: true };
});
registerDesktop({ readSettings, modelKey, getWindows: () => ({ agentWindow, companionWindow }) });
registerBrowser({ getUserDataPath: () => app.getPath('userData') });
registerDocuments(() => agentWindow);
registerArtifacts(() => agentWindow);
registerWorkspace({ getChosenFolder });
registerOffice({ getWindow: () => agentWindow, getSettings: readSettings });
registerCompanionConfig({ getWindow: () => agentWindow, readSettings });
registerPlanner({ readSettings, modelKey });

if (!instance) app.quit();
else {
  app.on('second-instance', () => showAgent());
  app.whenReady().then(() => {
    createTray(); createCompanion();
    globalShortcut.register('Control+Shift+Space', () => showAgent());
    globalShortcut.register('Control+Shift+D', () => showAgent(true));
    globalShortcut.register('Control+Shift+Backspace', () => agentWindow?.webContents.send('fluffy:agent:stop'));
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { stopWindowsVoice(); globalShortcut.unregisterAll(); tray?.destroy(); });
  app.on('window-all-closed', () => {});
}

