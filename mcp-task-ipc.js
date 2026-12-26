'use strict';

function registerMcpTaskUpdates(ipcMain, { getWindow, getTaskManager } = {}) {
  if (!ipcMain || typeof ipcMain.handle !== 'function' || typeof getWindow !== 'function' || typeof getTaskManager !== 'function')
    throw new Error('MCP task IPC dependencies are required.');
  ipcMain.handle('fluffy:mcp:task-update', (event, payload) => {
    const window = getWindow();
    if (!window || window.isDestroyed?.() || event.sender !== window.webContents)
      throw new Error('Only the Scold agent window can update MCP task status.');
    return getTaskManager().update(payload);
  });
}

module.exports = { registerMcpTaskUpdates };
