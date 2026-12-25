const { app, BrowserWindow, globalShortcut, ipcMain, safeStorage, shell, Tray, nativeImage, screen, session, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const smokeProfileArgument = process.argv.find(arg => arg.startsWith('--scold-smoke-profile='))?.slice('--scold-smoke-profile='.length);
const smokePhaseArgument = process.argv.find(arg => arg.startsWith('--scold-smoke-phase='))?.slice('--scold-smoke-phase='.length);
const packagedSmokePhase = smokePhaseArgument && ['first', 'restart'].includes(smokePhaseArgument) ? smokePhaseArgument : '';
if (smokeProfileArgument || smokePhaseArgument) {
  if (!smokeProfileArgument || !packagedSmokePhase || !path.isAbsolute(smokeProfileArgument) ||
      !path.basename(smokeProfileArgument).startsWith('scold-installed-smoke-'))
    throw new Error('Invalid isolated installer smoke profile.');
  app.setPath('userData', path.resolve(smokeProfileArgument));
}
const { presets, providerConfig } = require('./model-client');
const { stopWindowsVoice } = require('./voice');
const registerDesktop = require('./desktop');
const { registerBrowser } = require('./browser');
const { registerDocuments, getChosenFolder, warmAppCatalog } = require('./documents');
const { registerArtifacts } = require('./artifacts');
const { registerPlanner } = require('./planner');
const { loadBundledPlugins, registerPlugins } = require('./plugin-sdk');
const { registerWorkspace } = require('./workspace');
const { registerOffice } = require('./office');
const { sizes, appearanceSettings, readAppearance, updateImage, registerCompanionConfig } = require('./companion-config');
const { ChatStore } = require('./chat-store');
const { ProviderKeys } = require('./provider-keys');
const { renameSyncWithRetry } = require('./rename-retry');
const { resetLocalData } = require('./reset-local-data');
const { registerAgentState } = require('./agent-state');
const { registerConnectors } = require('./connectors');
const { createCursorOverlay } = require('./cursor-overlay');
const { autoUpdater } = require('electron-updater');

let agentWindow = null;
let companionWindow = null;
let tray = null;
let quitting = false;
let chatStore = null;
function getChatStore() {
  if (!chatStore) chatStore = new ChatStore(dataPath('chats.sqlite'));
  return chatStore;
}
const instance = app.requestSingleInstanceLock();
const dataPath = name => path.join(app.getPath('userData'), name);
const secretPath = provider => dataPath('provider-' + provider + '.bin');
const providerKeys = new ProviderKeys(app.getPath('userData'), safeStorage, presets);
const agentState = registerAgentState(dataPath('agent-state.json'));
const plugins = loadBundledPlugins();
registerPlugins(ipcMain, plugins);
const getConnectorNames = registerConnectors(app.getPath('userData'), url => shell.openExternal(url));
const modelClient = require('./model-client');
modelClient.setModelObserver(metric => agentState.recordMetric(metric));
modelClient.setFallbackKeyProvider(provider => providerKeys.read(provider));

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
    return { provider: 'groq', apiMode: presets.groq.mode, apiBase: presets.groq.base, model: presets.groq.model, personality: 'adaptive', speakReplies: false };
  }
}
function writeSettings(settings) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const temporary = dataPath('settings.json.tmp');
  fs.writeFileSync(temporary, JSON.stringify(settings, null, 2));
  renameSyncWithRetry(temporary, dataPath('settings.json'));
}
async function modelKey(settings) {
  const { provider } = providerConfig(settings);
  return providerKeys.read(provider);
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
  const titleBarOptions = process.platform === 'win32' || process.platform === 'linux'
    ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#ffffff', symbolColor: '#5f5f67', height: 56 } }
    : {};
  agentWindow = new BrowserWindow({
    ...compactBounds(),
    minWidth: 420, minHeight: 500,
    ...titleBarOptions,
    backgroundColor: '#ffffff',
    hasShadow: true, roundedCorners: true, resizable: true, movable: true,
    alwaysOnTop: true, skipTaskbar: false, title: 'Scold', show: !packagedSmokePhase,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  agentWindow.setAlwaysOnTop(true, 'floating');
  agentWindow.loadFile(path.join(__dirname, 'index.html'));
  agentWindow.once('ready-to-show', () => { if (!packagedSmokePhase) agentWindow?.show(); });
  agentWindow.on('close', event => {
    try { stopWindowsVoice(); } catch {}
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
ipcMain.on('fluffy:agent:show', () => showAgent());
ipcMain.on('fluffy:agent:hide-for-takeover', event => {
  if (event.sender === agentWindow?.webContents) agentWindow.hide();
});
ipcMain.on('fluffy:mascot:open', () => showAgent());
ipcMain.on('fluffy:mascot:hide', () => companionWindow?.hide());
ipcMain.on('fluffy:mascot:state', (_event, state) => {
  if (companionWindow && !companionWindow.isDestroyed()) companionWindow.webContents.send('fluffy:mascot:state', state);
});
ipcMain.handle('fluffy:settings:get', () => {
  const settings = readSettings();
  return { ...settings, providers: presets, configuredProviders: Object.keys(presets).filter(id => id !== 'local' && fs.existsSync(secretPath(id))) };
});
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.on('checking-for-update', () => agentWindow?.webContents.send('fluffy:updates:status', { text: 'Checking for updates…' }));
autoUpdater.on('update-available', info => agentWindow?.webContents.send('fluffy:updates:status', { text: 'Update ' + info.version + ' is available.', available: true }));
autoUpdater.on('update-not-available', () => agentWindow?.webContents.send('fluffy:updates:status', { text: 'Scold is up to date.', available: false }));
autoUpdater.on('download-progress', progress => agentWindow?.webContents.send('fluffy:updates:status', { text: 'Downloading update · ' + Math.round(progress.percent) + '%' }));
autoUpdater.on('update-downloaded', info => agentWindow?.webContents.send('fluffy:updates:status', { text: 'Update ' + info.version + ' is ready to install.', downloaded: true }));
autoUpdater.on('error', error => agentWindow?.webContents.send('fluffy:updates:status', { text: 'Update check failed: ' + String(error.message || 'network error').slice(0, 180) }));
ipcMain.handle('fluffy:updates:check', async () => {
  if (!app.isPackaged) return { text: 'Update checks are available in the installed app.' };
  await autoUpdater.checkForUpdates();
  return { text: 'Update check started.' };
});
ipcMain.handle('fluffy:updates:download', async () => {
  if (!app.isPackaged) throw new Error('Install the packaged app to download updates.');
  await autoUpdater.downloadUpdate(); return { started: true };
});
ipcMain.handle('fluffy:updates:install', () => {
  if (!app.isPackaged) throw new Error('Install the packaged app to apply updates.');
  autoUpdater.quitAndInstall(false, true); return { started: true };
});
ipcMain.handle('fluffy:settings:test-provider', async () => {
  const settings = { ...readSettings(), fallbackProvider: '' };
  const key = await modelKey(settings);
  const start = performance.now();
  const result = await modelClient.requestModel(settings, key, 'Reply with the word ready.',
    [{ role: 'user', content: 'Connection test.' }], null, null,
    { maxOutputTokens: 32, deadlineMs: 15000, reasoningEffort: 'none', task: 'setup-test' });
  if (!String(result || '').trim()) throw new Error('The provider returned an empty response.');
  return { provider: settings.provider, ms: Math.round(performance.now() - start) };
});
ipcMain.handle('fluffy:settings:save-key', async (_event, provider, key) => {
  await providerKeys.save(provider, key);
  return { saved: true };
});
ipcMain.on('fluffy:chats:store', (event, action, ...args) => {
  try {
    if (event.sender !== agentWindow?.webContents) throw new Error('Chat storage is unavailable.');
    const store = getChatStore();
    const methods = new Set(['getConversation', 'setConversation', 'deleteConversation', 'getArchives',
      'setArchives', 'legacyImported', 'importLegacy', 'markLegacyCleaned', 'clearChats']);
    if (!methods.has(action)) throw new Error('Unknown chat storage operation.');
    event.returnValue = { ok: true, value: store[action](...args) ?? null };
  } catch (error) {
    event.returnValue = { ok: false, error: String(error.message || 'Chat storage failed.') };
  }
});
ipcMain.handle('fluffy:settings:save', async (_event, values) => {
  if (values.apiKey && values.provider !== 'local') await providerKeys.save(values.provider, values.apiKey);
  const current = readSettings();
  const provider = Object.hasOwn(presets, values.provider) ? values.provider : 'openai';
  const preset = presets[provider];
  const next = { ...current, provider,
    fallbackProvider: Object.hasOwn(presets, values.fallbackProvider) && values.fallbackProvider !== provider ? values.fallbackProvider : '',
    apiBase: String(values.apiBase || preset.base).trim().replace(/\/+$/, ''),
    apiMode: values.apiMode === 'chat-completions' ? 'chat-completions' : preset.mode, model: String(values.model || preset.model).trim(),
    personality: ['adaptive', 'encouraging', 'playful', 'focused'].includes(values.personality) ? values.personality : 'adaptive', speakReplies: values.speakReplies === true };
  next.roleModels = { ...current.roleModels, [provider]: {
    fast: String(values.fastModel || '').trim().slice(0, 160), vision: String(values.visionModel || '').trim().slice(0, 160),
    deep: String(values.deepModel || '').trim().slice(0, 160)
  } };
  const previousAppearance = appearanceSettings(current.companionAppearance);
  next.companionAppearance = appearanceSettings({
    ...previousAppearance, ...values.companionAppearance, customImage: previousAppearance.customImage
  });
  if (values.companionImage !== undefined) {
    updateImage(values.companionImage);
    next.companionAppearance.customImage = values.companionImage !== null;
  }
  writeSettings(next);
  updateCompanion(next);
  return { saved: true };
});
const cursorOverlay = createCursorOverlay({ BrowserWindow, screen, app, enabled: () => agentState.data.preferences.cursorOverlay !== false });
registerDesktop({ readSettings, modelKey, getWindows: () => ({ agentWindow, companionWindow }),
  showCursor: cursorOverlay.show, hideCursor: cursorOverlay.hide });
const closeManagedBrowsers = registerBrowser({
  getUserDataPath: () => app.getPath('userData'),
  selectMediaResult: async (request, query, candidates) => {
    const { selectMediaResult } = require('./media-selection');
    const { requestModel } = require('./model-client');
    const settings = readSettings(), key = await modelKey(settings);
    return selectMediaResult(request, query, candidates, (instructions, input) =>
      requestModel(settings, key, instructions, [{ role: 'user', content: input }], null, null,
        { responseFormat: 'json', reasoningEffort: 'none', maxOutputTokens: 256, deadlineMs: 12000 }));
  }
});
registerDocuments(() => agentWindow);
registerArtifacts(() => agentWindow);
registerWorkspace({ getChosenFolder });
registerOffice({ getWindow: () => agentWindow, getSettings: readSettings });
registerCompanionConfig({ getWindow: () => agentWindow, readSettings });
registerPlanner({ readSettings, modelKey, getMemoryContext: () => agentState.context(), getSkills: () => agentState.data.skills, getConnectorNames, getPluginTools: () => plugins.list() });

if (!instance) app.quit();
else {
  app.on('second-instance', () => showAgent());
  app.whenReady().then(async () => {
    if (packagedSmokePhase) {
      try {
        createAgentWindow();
        const window = agentWindow;
        if (!window) throw new Error('The installed agent window did not open.');
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('The installed agent window did not finish loading.')), 30000);
          window.webContents.once('did-finish-load', () => { clearTimeout(timer); resolve(); });
          window.webContents.once('did-fail-load', (_event, code) => { clearTimeout(timer); reject(new Error('The installed agent window failed to load (' + code + ').')); });
        });
        const fixtureKey = 'gsk_offline_install_smoke_only';
        const result = await window.webContents.executeJavaScript(`(async () => {
          const settings = await window.fluffy.getSettings();
          const hint = document.querySelector('#setup-hint');
          const expectedHintHidden = settings.provider === 'local' || settings.configuredProviders.includes(settings.provider);
          for (let attempt = 0; hint.hidden !== expectedHintHidden && attempt < 120; attempt++)
            await new Promise(resolve => setTimeout(resolve, 25));
          const before = window.fluffy.chatStore('getConversation', 'installer-smoke');
          const setupHintVisible = !hint.hidden;
          if (${JSON.stringify(packagedSmokePhase)} === 'first') {
            window.fluffy.chatStore('setConversation', 'installer-smoke', [{ role: 'user', content: 'Offline installer smoke fixture' }]);
            await window.fluffy.saveProviderKey('groq', ${JSON.stringify(fixtureKey)});
          }
          const after = window.fluffy.chatStore('getConversation', 'installer-smoke');
          const savedSettings = await window.fluffy.getSettings();
          return { provider: settings.provider, configuredBefore: settings.configuredProviders,
            configuredProviders: savedSettings.configuredProviders, setupHintVisible,
            before: before?.[0]?.content || null, after: after?.[0]?.content || null };
        })()`);
        if (result.provider !== 'groq' || !Array.isArray(result.configuredBefore) || !Array.isArray(result.configuredProviders) ||
            !result.configuredProviders.includes('groq') ||
            result.after !== 'Offline installer smoke fixture' ||
            (packagedSmokePhase === 'first' ? result.before !== null || result.setupHintVisible !== true || result.configuredBefore.includes('groq')
              : result.before !== 'Offline installer smoke fixture' || result.setupHintVisible !== false))
          throw new Error('Installed app first-run or persistence state did not match expectations.');
        if (await providerKeys.read('groq') !== fixtureKey)
          throw new Error('The placeholder provider key did not survive secure storage and restart.');
        const summary = { phase: packagedSmokePhase, passed: true,
          provider: result.provider, keyPersisted: result.configuredProviders.includes('groq'),
          conversationPersisted: result.after === 'Offline installer smoke fixture' };
        fs.writeFileSync(dataPath('packaged-smoke-result-' + packagedSmokePhase + '.json'), JSON.stringify(summary));
        console.log('SCOLD_INSTALLED_SMOKE ' + JSON.stringify(summary));
        app.quit();
      } catch (error) {
        console.error('SCOLD_INSTALLED_SMOKE_FAILED ' + String(error.message || error).slice(0, 240));
        app.exit(1);
      }
      return;
    }
    if (app.commandLine.hasSwitch('reset-local-data')) {
      // This one-time maintenance operation keeps settings.json and provider keys.
      // Clear renderer data first so old chats cannot be imported into a new database.
      await resetLocalData(app.getPath('userData'), session.defaultSession);
      showAgent();
    }
    if (app.commandLine.hasSwitch('clear-chat-history')) {
      // Explicit one-time maintenance command. Credentials and all non-chat data remain untouched.
      getChatStore().clearChats();
      showAgent(); // Removes the legacy renderer chat keys after the database is committed.
    }
    createTray(); createCompanion();
    if (process.platform === 'win32') void warmAppCatalog().catch(() => {});
    if (app.isPackaged) setTimeout(() => autoUpdater.checkForUpdates().catch(error =>
      agentWindow?.webContents.send('fluffy:updates:status', { text: 'Update check failed: ' + String(error.message || 'network error').slice(0, 180) })), 8000);
    globalShortcut.register('Control+Shift+Space', () => showAgent());
    globalShortcut.register('Control+Shift+D', () => showAgent(true));
    globalShortcut.register('Control+Shift+Backspace', () => agentWindow?.webContents.send('fluffy:agent:stop'));
  }).catch(error => {
    if (packagedSmokePhase) {
      console.error('SCOLD_INSTALLED_SMOKE_FAILED ' + String(error.message || error).slice(0, 240));
      app.exit(1);
      return;
    }
    dialog.showErrorBox('Scold could not reset local data', String(error.message || error));
    app.quit();
  });
  app.on('before-quit', () => { quitting = true; try { agentState.flushMetrics(); } catch {} });
  app.on('will-quit', () => { stopWindowsVoice(); globalShortcut.unregisterAll(); tray?.destroy(); chatStore?.close(); closeManagedBrowsers?.(); });
  app.on('window-all-closed', () => {});
}

