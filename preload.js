const { contextBridge, ipcRenderer } = require('electron');
const invoke = (channel, ...args) => ipcRenderer.invoke('fluffy:' + channel, ...args);
const send = (channel, ...args) => { ipcRenderer.send('fluffy:' + channel, ...args); };
const listen = (channel, callback) => { ipcRenderer.on('fluffy:' + channel, (_event, value) => callback(value)); };
contextBridge.exposeInMainWorld('fluffy', {
  chatStore: (action, ...args) => {
    const result = ipcRenderer.sendSync('fluffy:chats:store', action, ...args);
    if (!result?.ok) throw new Error(result?.error || 'Chat storage failed.');
    return result.value;
  },
  getSettings: () => invoke('settings:get'),
  testSavedProvider: () => invoke('settings:test-provider'),
  agentState: (action, ...args) => invoke('state:' + action, ...args),
  connectors: (action, ...args) => invoke('connectors:' + action, ...args),
  checkForUpdate: () => invoke('updates:check'),
  downloadUpdate: () => invoke('updates:download'),
  installUpdate: () => invoke('updates:install'),
  onUpdateStatus: callback => listen('updates:status', callback),
  saveSettings: values => invoke('settings:save', values),
  saveProviderKey: (provider, key) => invoke('settings:save-key', provider, key),
  getCompanionAppearance: () => invoke('companion:appearance'),
  pickCompanionImage: () => invoke('companion:pick-image'),
  onCompanionAppearance: callback => listen('companion:appearance', callback),
  planTask: payload => invoke('agent:plan', payload),
  runPlugin: payload => invoke('plugins:run', payload),
  verifyTask: payload => invoke('agent:verify', payload),
  onAgentProgress: callback => listen('agent:progress', callback),
  parallelAnalysis: payload => invoke('agent:parallel', payload),
  analyzeWorker: payload => invoke('agent:worker', payload),
  cancelAgentTask: taskId => send('agent:cancel', String(taskId || '')),
  pickFile: () => invoke('files:pick'),
  pickOpenFile: () => invoke('files:pick-open'),
  openFolderFile: name => invoke('files:open-folder-file', name),
  pickFolder: () => invoke('files:folder'),
  readFolderFile: name => invoke('files:read-folder', name),
  findApps: (query, refresh = false) => invoke('files:find-apps', query, refresh),
  openApp: (name, appId) => invoke('files:open-app', name, appId),
  openUrl: url => invoke('files:open-url', url),
  // Browser actions stay behind the main-process CDP controller and its URL/safety checks.
  browserAction: payload => invoke('browser:action', payload),
  saveArtifact: payload => invoke('artifact:save', payload),
  prepareFolderWrite: payload => invoke('workspace:prepare-write', payload),
  commitFolderWrite: id => invoke('workspace:commit-write', id),
  discardFolderWrite: id => send('workspace:discard-write', id),
  readClipboard: () => invoke('clipboard:read'),
  writeClipboard: text => invoke('clipboard:write', text),
  officeDestination: () => invoke('office:destination'),
  listOfficeDocuments: () => invoke('office:list'),
  previewOfficeDocument: id => invoke('office:preview', id),
  selectOfficeDocument: id => invoke('office:select', id),
  clearOfficeDocument: () => invoke('office:clear'),
  readSelectedOffice: () => invoke('office:read-selected'),
  prepareOfficeEdit: change => invoke('office:prepare-edit', change),
  prepareOfficeSave: saveAs => invoke('office:prepare-save', saveAs),
  commitOfficeAction: id => invoke('office:commit', id),
  discardOfficeAction: id => send('office:discard', id),
  startVoice: options => invoke('voice:start', options),
  stopVoice: id => invoke('voice:stop', id),
  onVoiceEvent: callback => listen('voice:event', callback),
  showAgentWindow: () => send('agent:show'),
  hideAgentForTakeover: () => send('agent:hide-for-takeover'),
  onAssistantFocus: callback => listen('agent:focus', callback),
  onVoiceShortcut: callback => listen('voice:shortcut', callback),
  onStopShortcut: callback => listen('agent:stop', callback),
  setMascotState: (mood, label) => send('mascot:state', { mood, label }),
  onMascotState: callback => listen('mascot:state', callback),
  openFromMascot: () => send('mascot:open'),
  hideMascot: () => send('mascot:hide'),
  listDesktopWindows: () => invoke('desktop:windows'),
  listDesktopTargets: () => invoke('desktop:targets'),
  captureDesktopScreen: displayId => invoke('desktop:capture-screen', displayId),
  captureDesktopWindow: id => invoke('desktop:capture-preview', id),
  analyzeDesktopWindow: payload => invoke('desktop:analyze-window', payload),
  cancelDesktopAnalysis: id => send('desktop:cancel-analysis', id),
  cancelDesktopExecution: id => send('desktop:cancel-execution', id),
  executeDesktopActions: payload => invoke('desktop:execute-actions', payload),
  onDesktopActionProgress: callback => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('fluffy:desktop:action-progress', listener);
    return () => ipcRenderer.removeListener('fluffy:desktop:action-progress', listener);
  },
  discardDesktopPreview: id => send('desktop:discard-preview', id)
});
