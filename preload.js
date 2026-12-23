const { contextBridge, ipcRenderer } = require('electron');
const invoke = (channel, ...args) => ipcRenderer.invoke('fluffy:' + channel, ...args);
const send = (channel, ...args) => { ipcRenderer.send('fluffy:' + channel, ...args); };
const listen = (channel, callback) => { ipcRenderer.on('fluffy:' + channel, (_event, value) => callback(value)); };
contextBridge.exposeInMainWorld('fluffy', {
  getSettings: () => invoke('settings:get'),
  saveSettings: values => invoke('settings:save', values),
  planTask: payload => invoke('agent:plan', payload),
  pickFile: () => invoke('files:pick'),
  pickFolder: () => invoke('files:folder'),
  readFolderFile: name => invoke('files:read-folder', name),
  openApp: name => invoke('files:open-app', name),
  openUrl: url => invoke('files:open-url', url),
  saveArtifact: payload => invoke('artifact:save', payload),
  prepareFolderWrite: payload => invoke('workspace:prepare-write', payload),
  commitFolderWrite: id => invoke('workspace:commit-write', id),
  discardFolderWrite: id => send('workspace:discard-write', id),
  readClipboard: () => invoke('clipboard:read'),
  writeClipboard: text => invoke('clipboard:write', text),
  startVoice: options => invoke('voice:start', options),
  stopVoice: id => invoke('voice:stop', id),
  onVoiceEvent: callback => listen('voice:event', callback),
  setExpanded: value => invoke('window:expand', value),
  showAgentWindow: () => send('agent:show'),
  onAssistantFocus: callback => listen('agent:focus', callback),
  onVoiceShortcut: callback => listen('voice:shortcut', callback),
  setMascotState: (mood, label) => send('mascot:state', { mood, label }),
  onMascotState: callback => listen('mascot:state', callback),
  openFromMascot: () => send('mascot:open'),
  hideMascot: () => send('mascot:hide'),
  listDesktopWindows: () => invoke('desktop:windows'),
  captureDesktopWindow: id => invoke('desktop:capture-preview', id),
  analyzeDesktopWindow: payload => invoke('desktop:analyze-window', payload),
  executeDesktopActions: payload => invoke('desktop:execute-actions', payload),
  discardDesktopPreview: id => send('desktop:discard-preview', id)
});
