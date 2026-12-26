const { app, BrowserWindow, globalShortcut, ipcMain, safeStorage, shell, Tray, nativeImage, screen, session, dialog, desktopCapturer } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const smokeProfileArgument = process.argv.find(arg => arg.startsWith('--scold-smoke-profile='))?.slice('--scold-smoke-profile='.length);
const mcpSmokeProfileArgument = process.argv.find(arg => arg.startsWith('--scold-mcp-smoke-profile='))?.slice('--scold-mcp-smoke-profile='.length);
const smokePhaseArgument = process.argv.find(arg => arg.startsWith('--scold-smoke-phase='))?.slice('--scold-smoke-phase='.length);
const packagedSmokePhase = smokePhaseArgument && ['first', 'restart'].includes(smokePhaseArgument) ? smokePhaseArgument : '';
if (smokeProfileArgument || smokePhaseArgument) {
  if (!smokeProfileArgument || !packagedSmokePhase || !path.isAbsolute(smokeProfileArgument) ||
      !path.basename(smokeProfileArgument).startsWith('scold-installed-smoke-'))
    throw new Error('Invalid isolated installer smoke profile.');
  app.setPath('userData', path.resolve(smokeProfileArgument));
}
if (mcpSmokeProfileArgument) {
  if (!path.isAbsolute(mcpSmokeProfileArgument) || !path.basename(mcpSmokeProfileArgument).startsWith('scold-mcp-smoke-'))
    throw new Error('Invalid isolated MCP smoke profile.');
  app.setPath('userData', path.resolve(mcpSmokeProfileArgument));
}
if (process.env.SCOLD_APP_USER_DATA) {
  if (!path.isAbsolute(process.env.SCOLD_APP_USER_DATA)) throw new Error('SCOLD_APP_USER_DATA must be an absolute path.');
  app.setPath('userData', path.resolve(process.env.SCOLD_APP_USER_DATA));
}
const { presets, providerConfig } = require('./model-client');
const { stopWindowsVoice, stopSpeech, listSpeechLanguages } = require('./voice');
const { spawn } = require('node:child_process');
const { createInputGuard } = require('./input-guard');
const { connectRealtime } = require('./realtime-connect');
const { checkSetup } = require('./setup-check');
const registerDesktop = require('./desktop');
const { registerBrowser, resolveBrowserExecutable } = require('./browser');
const { registerDocuments, getChosenFolder, warmAppCatalog, searchInstalledApps } = require('./documents');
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
const { registerMeetingNotes } = require('./meeting-notes');
const { registerConnectors } = require('./connectors');
const { createCursorOverlay } = require('./cursor-overlay');
const { McpTaskManager } = require('./mcp-task-manager');
const { registerMcpTaskUpdates } = require('./mcp-task-ipc');
const { createMcpBridgeServer, resolveMcpEndpoint } = require('./mcp-bridge');
const { preparePreview, PREVIEW_MAX_WIDTH, PREVIEW_MAX_HEIGHT } = require('./window-preview');
const { captureApprovedMcpWindow } = require('./mcp-screenshot');
const { resolveMcpAccessPath, readOrCreateMcpAccess } = require('./mcp-auth');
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
const mcpAccess = readOrCreateMcpAccess(resolveMcpAccessPath({ appUserDataDir: app.getPath('userData') }));
const secretPath = provider => dataPath('provider-' + provider + '.bin');
const providerKeys = new ProviderKeys(app.getPath('userData'), safeStorage, presets);
require('./groq-transcription').registerGroqTranscription(providerKeys, () => readSettings());
const agentState = registerAgentState(dataPath('agent-state.json'));
const mcpTasks = new McpTaskManager({
  initialTasks: agentState.data.mcpTasks,
  onChange: tasks => { agentState.data.mcpTasks = tasks; agentState.save(); },
  start: task => {
    if (!agentWindow || agentWindow.isDestroyed()) createAgentWindow();
    const target = agentWindow;
    const dispatch = () => {
      if (!target || target.isDestroyed()) {
        mcpTasks.update({ taskId: task.taskId, status: 'failed', result: 'The Scold agent window closed before the task started.' });
        return;
      }
      target.show(); target.focus();
      target.webContents.send('fluffy:mcp:task-start', task);
    };
    if (target.webContents.isLoading()) target.webContents.once('did-finish-load', dispatch);
    else dispatch();
    return true;
  },
  cancel: taskId => {
    if (agentWindow && !agentWindow.isDestroyed()) agentWindow.webContents.send('fluffy:mcp:task-cancel', { taskId });
  }
});
registerMcpTaskUpdates(ipcMain, { getWindow: () => agentWindow, getTaskManager: () => mcpTasks });
let mcpBridge = null;
const plugins = loadBundledPlugins();
registerPlugins(ipcMain, plugins);
const getConnectorNames = registerConnectors(app.getPath('userData'), url => shell.openExternal(url), {
  getSelections: () => agentState.data.preferences.meetingCalendars || {},
  getPreferences: () => agentState.data.preferences,
  saveSelections: selections => { agentState.data.preferences.meetingCalendars = selections; agentState.save(); }
});
const modelClient = require('./model-client');
modelClient.setModelObserver(metric => agentState.recordMetric(metric));
modelClient.setFallbackKeyProvider(provider => providerKeys.read(provider),
  () => Object.keys(presets).filter(id => id !== 'local' && providerKeys.configured(id)));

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
registerMeetingNotes(ipcMain, { readSettings, modelKey });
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
// These windows hold the preload bridge, so they must never load outside content.
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => { if (url !== contents.getURL()) event.preventDefault(); });
});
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
    alwaysOnTop: true, skipTaskbar: false, title: 'Scold', show: !packagedSmokePhase && !mcpSmokeProfileArgument,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  agentWindow.setAlwaysOnTop(true, 'floating');
  agentWindow.loadFile(path.join(__dirname, 'index.html'));
  agentWindow.once('ready-to-show', () => { if (!packagedSmokePhase && !mcpSmokeProfileArgument) agentWindow?.show(); });
  agentWindow.on('close', event => {
    try { stopWindowsVoice(); } catch {}
    agentWindow?.webContents.send('fluffy:voice:shutdown');
    if (!quitting) { event.preventDefault(); agentWindow.hide(); }
  });
  // Reload a crashed chat window. Saved checkpoints then offer the task for review.
  let lastCrash = 0;
  agentWindow.webContents.on('render-process-gone', (_event, details) => {
    if (quitting || details.reason === 'clean-exit' || !agentWindow || agentWindow.isDestroyed()) return;
    const repeated = Date.now() - lastCrash < 60000;
    lastCrash = Date.now();
    if (repeated) dialog.showErrorBox('Scold’s chat window stopped', 'It closed twice within a minute (' + details.reason + '). Quit Scold from the tray and open it again.');
    else agentWindow.reload();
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
  if (event.sender === agentWindow?.webContents) {
    agentWindow.webContents.send('fluffy:voice:shutdown');
    agentWindow.hide();
  }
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
async function testSavedProvider() {
  const settings = { ...readSettings(), fallbackProvider: '', autoSwitch: false };
  const key = await modelKey(settings);
  const start = performance.now();
  const result = await modelClient.requestModel(settings, key, 'Reply with the word ready.',
    [{ role: 'user', content: 'Connection test.' }], null, null,
    { maxOutputTokens: 32, deadlineMs: 15000, reasoningEffort: 'none', task: 'setup-test' });
  if (!String(result || '').trim()) throw new Error('The provider returned an empty response.');
  return { provider: settings.provider, ms: Math.round(performance.now() - start) };
}
ipcMain.handle('fluffy:settings:test-provider', testSavedProvider);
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
  const next = { ...current, provider, autoSwitch: values.autoSwitch === undefined ? current.autoSwitch === true : values.autoSwitch === true,
    fallbackProvider: Object.hasOwn(presets, values.fallbackProvider) && values.fallbackProvider !== provider ? values.fallbackProvider : '',
    apiBase: String(values.apiBase || preset.base).trim().replace(/\/+$/, ''),
    apiMode: values.apiMode === 'chat-completions' ? 'chat-completions' : preset.mode, model: String(values.model || preset.model).trim(),
    personality: ['adaptive', 'encouraging', 'playful', 'focused'].includes(values.personality) ? values.personality : 'adaptive', speakReplies: values.speakReplies === true };
  // Switching uses the model last chosen for each provider at its own address.
  if (next.apiBase === preset.base) next.providerModels = { ...current.providerModels, [provider]: next.model.slice(0, 160) };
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
const nativePath = name => app.isPackaged ? path.join(process.resourcesPath, name) : path.join(__dirname, 'native', name);
const inputGuard = createInputGuard({
  spawnHelper: () => process.platform === 'win32' ? spawn(nativePath('FluffyGuard.exe'), [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }) : null,
  onStop: () => agentWindow?.webContents.send('fluffy:agent:stop'),
  enabled: () => agentState.data.preferences.pauseOnInput !== false
});
const cursorOverlay = createCursorOverlay({ BrowserWindow, screen, app, enabled: () => agentState.data.preferences.cursorOverlay !== false });
registerDesktop({ readSettings, modelKey, getWindows: () => ({ agentWindow, companionWindow }),
  showCursor: cursorOverlay.show, hideCursor: cursorOverlay.hide,
  inputGuard, getPreferences: () => agentState.data.preferences });
ipcMain.on('fluffy:guard:active', (event, active) => {
  if (event.sender !== agentWindow?.webContents) return;
  if (active) inputGuard.hold('task'); else inputGuard.release('task');
});
ipcMain.handle('fluffy:voice:realtime-connect', async (_event, sdp, language) => {
  let key = '';
  try { key = await providerKeys.read('openai'); } catch {}
  return connectRealtime({ sdp, language, key });
});
ipcMain.handle('fluffy:setup:check', () => checkSetup({
  settings: readSettings(), hasKey: provider => providerKeys.configured(provider), testModel: testSavedProvider,
  helperPaths: ['FluffyDesktop.exe', 'FluffyVoice.exe', 'FluffyOffice.exe', 'FluffyGuard.exe'].map(nativePath),
  findBrowser: () => resolveBrowserExecutable('chrome').catch(() => resolveBrowserExecutable('edge')), speechLanguages: listSpeechLanguages, guardStatus: inputGuard.status,
  secureStorage: safeStorage.isEncryptionAvailable()
}));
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
registerPlanner({ readSettings, modelKey, getMemoryContext: request => agentState.context(request), getSkills: () => agentState.data.skills, getConnectorNames, getPluginTools: () => plugins.list() });

async function dispatchMcpBridge(method, params = {}) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('Invalid MCP bridge parameters.');
  if (method === 'tasks.submit') return mcpTasks.submit(params.prompt, params.mode === 'plan' ? 'plan' : 'ask');
  if (method === 'tasks.get') return mcpTasks.get(params.taskId) || { error: 'Unknown MCP task.' };
  if (method === 'tasks.list') return mcpTasks.list(params.limit);
  if (method === 'tasks.cancel') return mcpTasks.cancel(params.taskId) || { error: 'Unknown MCP task.' };
  if (method === 'skills.list') return agentState.data.skills.slice(0, 50).map(skill => ({
    name: String(skill.name || '').slice(0, 80), kind: skill.workflow?.kind || 'prompt', hasWorkflow: Boolean(skill.workflow)
  }));
  if (method === 'skills.run') {
    const name = String(params.name || '').trim().slice(0, 80);
    if (!name || /[\r\n]/.test(name)) throw new Error('Enter a saved skill name on one line.');
    const skill = agentState.data.skills.find(item => String(item.name || '').toLowerCase() === name.toLowerCase());
    if (!skill?.workflow) throw new Error('No saved workflow matches that skill name.');
    const inputs = params.inputs && typeof params.inputs === 'object' && !Array.isArray(params.inputs) ? params.inputs : {};
    const serialized = JSON.stringify(inputs);
    if (serialized.length > 4000) throw new Error('Skill inputs are limited to 4,000 characters.');
    return mcpTasks.submit('/skill ' + skill.name + ' -- ' + serialized, params.mode === 'plan' ? 'plan' : 'ask');
  }
  if (method === 'apps.search') return (await searchInstalledApps(String(params.query || '').slice(0, 120))).slice(0, 25);
  if (method === 'desktop.windows') {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 } });
    return sources.filter(source => source.name && !/Fluffy Scold/i.test(source.name)).slice(0, 80)
      .map(source => ({ id: String(source.id).slice(0, 200), name: String(source.name).slice(0, 180) }));
  }
  if (method === 'desktop.capture-window') {
    showAgent();
    return captureApprovedMcpWindow({ windowId: params.windowId,
      getSources: size => desktopCapturer.getSources({ types: ['window'], thumbnailSize: size }),
      confirm: async name => {
        const approval = await dialog.showMessageBox(agentWindow, {
          type: 'question', title: 'Share an app screenshot with MCP',
          message: 'Allow the connected MCP client to receive a screenshot of “' + name + '”?',
          detail: 'Scold captures one fresh image of this exact app window, resizes it to at most 1024 × 640 pixels and returns it to the connected MCP client.',
          buttons: ['Share screenshot', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true
        });
        return approval.response === 0;
      }, preparePreview });
  }
  if (method === 'app.shutdown' && process.env.SCOLD_MCP_SHUTDOWN_APP_ON_EXIT === '1') {
    setTimeout(() => { quitting = true; app.quit(); }, 150);
    return { stopped: true };
  }
  throw new Error('Unknown Scold bridge operation.');
}

// Problems that limit a feature without preventing Scold from being used.
const startupNotices = [];
function showStartupNotices() {
  if (!startupNotices.length) return;
  const text = startupNotices.join('\n');
  console.error('Scold startup: ' + text);
  tray?.setToolTip(('Scold: ' + startupNotices[0]).slice(0, 120));
  if (process.platform === 'win32') tray?.displayBalloon({ iconType: 'warning', title: 'Scold started with a problem', content: text.slice(0, 250) });
}

async function startMcpBridge() {
  if (mcpBridge) return;
  const bridge = createMcpBridgeServer({ endpoint: resolveMcpEndpoint(), dispatch: dispatchMcpBridge,
    token: mcpAccess.token, allowedScopes: mcpAccess.scopes });
  await bridge.listen();
  mcpBridge = bridge;
}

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
    if (mcpSmokeProfileArgument) {
      createAgentWindow();
      const window = agentWindow;
      if (!window) throw new Error('The Scold window did not open for the MCP bridge smoke check.');
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The Scold window did not finish loading for the MCP bridge smoke check.')), 30000);
        window.webContents.once('did-finish-load', () => { clearTimeout(timer); resolve(); });
        window.webContents.once('did-fail-load', (_event, code) => { clearTimeout(timer); reject(new Error('The Scold window failed to load (' + code + ').')); });
      });
      await startMcpBridge();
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
    // MCP is an optional integration. A busy pipe must not stop the app from opening.
    try { await startMcpBridge(); }
    catch (error) { startupNotices.push('MCP tools are unavailable: ' + String(error.message || error).slice(0, 160)); }
    if (agentState.damagedCopy) startupNotices.push('Saved memory and skills could not be read, so Scold started with empty ones. The damaged file was kept as ' + path.basename(agentState.damagedCopy) + '.');
    if (process.platform === 'win32') void warmAppCatalog().catch(() => {});
    if (app.isPackaged) setTimeout(() => autoUpdater.checkForUpdates().catch(error =>
      agentWindow?.webContents.send('fluffy:updates:status', { text: 'Update check failed: ' + String(error.message || 'network error').slice(0, 180) })), 8000);
    const shortcuts = { 'Control+Shift+Space': ['open Scold', () => showAgent()], 'Control+Shift+D': ['start voice typing', () => showAgent(true)],
      'Control+Shift+Backspace': ['stop a task', () => agentWindow?.webContents.send('fluffy:agent:stop')] };
    for (const [keys, [purpose, run]] of Object.entries(shortcuts)) {
      if (!globalShortcut.register(keys, run)) startupNotices.push('Another app uses ' + keys.replaceAll('Control', 'Ctrl') + ', so it will not ' + purpose + '. Use the tray menu instead.');
    }
    showStartupNotices();
  }).catch(error => {
    if (packagedSmokePhase || mcpSmokeProfileArgument) {
      console.error((packagedSmokePhase ? 'SCOLD_INSTALLED_SMOKE_FAILED ' : 'SCOLD_MCP_SMOKE_FAILED ') + String(error.message || error).slice(0, 240));
      app.exit(1);
      return;
    }
    dialog.showErrorBox('Scold could not finish starting', String(error.message || error));
    app.quit();
  });
  app.on('before-quit', () => { quitting = true; try { agentState.flushMetrics(); } catch {} });
  let browsersClosed = false;
  app.on('will-quit', event => {
    // Give the background browser a moment to close, or it would outlive Scold unseen.
    const closing = browsersClosed ? null : closeManagedBrowsers();
    browsersClosed = true;
    if (closing) {
      event.preventDefault();
      // Quit again from a later task: Electron ignores a request made while quitting.
      Promise.race([closing.catch(() => {}), new Promise(resolve => setTimeout(resolve, 2000))]).then(() => setTimeout(() => app.quit(), 0));
      return;
    }
    stopWindowsVoice(); stopSpeech(); inputGuard.stop(); globalShortcut.unregisterAll(); tray?.destroy(); chatStore?.close(); mcpBridge?.close().catch(() => {});
  });
  app.on('window-all-closed', () => {});
}

