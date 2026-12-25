const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', { onShow: callback => ipcRenderer.on('overlay:show', (_event, value) => callback(value)) });
