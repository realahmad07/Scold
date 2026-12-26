const { app, ipcMain } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createVoiceSupervisor } = require('./voice-supervisor');
const voiceExecutable = () => app.isPackaged ? path.join(process.resourcesPath, 'FluffyVoice.exe') : path.join(__dirname, 'native', 'FluffyVoice.exe');
const listSpeechLanguages = () => new Promise((resolve, reject) => {
  execFile(voiceExecutable(), ['--languages'], { windowsHide: true, timeout: 10000 }, (error, stdout) => {
    if (error) return reject(new Error('Could not list Windows speech languages.'));
    const languages = stdout.split(/\r?\n/).flatMap(line => {
      try { const item = JSON.parse(line); return item.type === 'language' ? [item.text] : []; } catch { return []; }
    });
    resolve([...new Set(languages)]);
  });
});
ipcMain.handle('fluffy:voice:languages', listSpeechLanguages);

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
let speakingChild = null;
function stopSpeech() {
  if (speakingChild) { const child = speakingChild; speakingChild = null; child.kill(); }
}
ipcMain.handle('fluffy:voice:speak', (_event, value) => {
  const text = String(value || '').trim().slice(0, 8000);
  if (!text) return Promise.resolve(false);
  stopSpeech();
  const executable = app.isPackaged ? path.join(process.resourcesPath, 'FluffyVoice.exe') : path.join(__dirname, 'native', 'FluffyVoice.exe');
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['--speak'], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    speakingChild = child;
    child.once('error', error => { if (speakingChild === child) speakingChild = null; reject(error); });
    child.once('exit', code => {
      const current = speakingChild === child;
      if (current) speakingChild = null;
      if (current && code !== 0) reject(new Error('Windows speech output could not start.'));
      else resolve(current && code === 0);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(text, 'utf8');
  });
});
ipcMain.handle('fluffy:voice:stop-speech', () => { stopSpeech(); return true; });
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

module.exports = { stopWindowsVoice, stopSpeech, listSpeechLanguages };
