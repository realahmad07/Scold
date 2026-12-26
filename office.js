const { app, ipcMain, dialog } = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { providerDestinations } = require('./model-client');

function runOffice(job) {
  const executable = app.isPackaged
    ? path.join(process.resourcesPath, 'FluffyOffice.exe')
    : path.join(__dirname, 'native', 'FluffyOffice.exe');
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '', errorText = '', stopped = false;
    const timer = setTimeout(() => { stopped = true; child.kill(); }, 45000);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.length > 2000000) { stopped = true; child.kill(); }
    });
    child.stderr.on('data', chunk => { errorText = (errorText + chunk).slice(-1000); });
    child.stdin.on('error', () => {});
    child.once('error', () => { clearTimeout(timer); reject(new Error('The Office helper could not start. Rebuild the native helpers.')); });
    child.once('close', code => {
      clearTimeout(timer);
      if (stopped || code !== 0) {
        const warning = ['apply', 'save'].includes(job.operation)
          ? ' Check the open file before retrying because an edit or save may have partially completed.' : '';
        return reject(new Error((stopped ? 'The Office operation timed out.' : errorText.trim() || 'Office could not complete the operation.') + warning));
      }
      try { resolve(JSON.parse(output)); }
      catch { reject(new Error('The Office helper returned an unreadable result. Check the open file before retrying.')); }
    });
    child.stdin.end(JSON.stringify(job), 'utf8');
  });
}

function registerOffice({ getWindow, getSettings }) {
  let candidates = new Map(), selected = null;
  const prepared = new Map();
  function current() {
    if (!selected) throw new Error('Choose an open Office file first.');
    return selected;
  }
  function expire() {
    for (const [id, item] of prepared) if (Date.now() - item.createdAt > 5 * 60000) prepared.delete(id);
  }
  function store(item) {
    expire();
    const id = randomUUID(); prepared.set(id, { ...item, createdAt: Date.now() }); return id;
  }
  const target = item => ({ kind: item.kind, locator: item.locator });
  async function read(item) {
    const result = await runOffice({ operation: 'read', ...target(item) });
    return { kind: item.kind, name: result.info.name, text: result.text.slice(0, 23000), complete: result.complete && result.text.length <= 23000 };
  }
  ipcMain.handle('fluffy:office:destination', () => providerDestinations(getSettings()));
  ipcMain.handle('fluffy:office:list', async () => {
    const docs = await runOffice({ operation: 'list' });
    candidates = new Map();
    return docs.map(item => {
      const id = randomUUID(); candidates.set(id, item);
      return { id, kind: item.kind, name: item.name };
    });
  });
  ipcMain.handle('fluffy:office:preview', async (_event, id) => {
    const item = candidates.get(String(id));
    if (!item) throw new Error('Refresh the Office file list and choose a file again.');
    return read(item);
  });
  ipcMain.handle('fluffy:office:select', (_event, id) => {
    const item = candidates.get(String(id));
    if (!item) throw new Error('Refresh the Office file list and choose a file again.');
    selected = item; return { kind: item.kind, name: item.name };
  });
  ipcMain.handle('fluffy:office:clear', () => { selected = null; });
  ipcMain.handle('fluffy:office:read-selected', () => read(current()));
  ipcMain.handle('fluffy:office:prepare-edit', async (_event, change) => {
    const item = current();
    const result = await runOffice({ operation: 'prepare', ...target(item), change });
    const id = store({ operation: 'apply', item, change, expected: result.expected });
    return { id, name: item.name, description: result.description, before: result.before, after: result.after };
  });
  ipcMain.handle('fluffy:office:prepare-save', async (_event, saveAs) => {
    const item = current(), info = await runOffice({ operation: 'info', ...target(item) });
    let savePath = '';
    if (!info.saved || saveAs === true) {
      const ext = { word: 'docx', excel: 'xlsx', powerpoint: 'pptx' }[item.kind];
      const picked = await dialog.showSaveDialog(getWindow(), {
        title: 'Choose an Office file destination', defaultPath: item.name.replace(/\.[^.]+$/, '') + '.' + ext,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
      });
      if (picked.canceled || !picked.filePath) return null;
      if (path.extname(picked.filePath).toLowerCase() !== '.' + ext) throw new Error('Choose the suggested Office file format.');
      savePath = picked.filePath;
    }
    const id = store({ operation: 'save', item, savePath });
    return { id, name: item.name, target: savePath || info.locator };
  });
  ipcMain.handle('fluffy:office:commit', async (_event, id) => {
    expire();
    const item = prepared.get(String(id)); prepared.delete(String(id));
    if (!item) throw new Error('The Office preview expired. Prepare the action again.');
    const result = await runOffice({ operation: item.operation, ...target(item.item), change: item.change, expected: item.expected, savePath: item.savePath });
    if (item.operation === 'save' && result.info) {
      const previous = item.item;
      selected = { ...previous, ...result.info };
    }
    return { name: result.info?.name || item.item.name, verification: result.verification || null };
  });
  ipcMain.on('fluffy:office:discard', (_event, id) => prepared.delete(String(id)));
}
module.exports = { registerOffice };
