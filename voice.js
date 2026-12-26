const { app, ipcMain } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createVoiceSupervisor } = require('./voice-supervisor');

const voice = createVoiceSupervisor({
  spawnVoice(language) {
    const executable = app.isPackaged ? path.join(process.resourcesPath, 'FluffyVoice.exe') : path.join(__dirname, 'native', 'FluffyVoice.exe');
    return spawn(executable, [language], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  },
  send(owner, data) {
    if (!owner.isDestroyed()) owner.send('fluffy:voice:event', data);
  }
});
let ownerCleanup = null;
function stopWindowsVoice(id) {
  voice.stop(id);
  if (!id || ownerCleanup?.id === id) { ownerCleanup?.remove(); ownerCleanup = null; }
}
ipcMain.handle('fluffy:voice:start', (event, options) => {
  ownerCleanup?.remove();
  const id = String(options?.id || randomUUID()).slice(0, 120), owner = event.sender;
  const destroyed = () => stopWindowsVoice(id);
  owner.once('destroyed', destroyed);
  ownerCleanup = { id, remove: () => owner.removeListener('destroyed', destroyed) };
  return voice.start({ id, language: String(options?.language || 'en-US').slice(0, 35),
    continuous: options?.continuous === true, owner });
});
ipcMain.handle('fluffy:voice:stop', (_event, id) => { stopWindowsVoice(String(id || '')); return true; });

module.exports = { stopWindowsVoice };
