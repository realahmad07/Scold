const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ipcMain, clipboard } = require('electron');
const { normalizeArtifact, renderArtifact, artifactFormats } = require('./artifacts');
const { renameWithRetry } = require('./rename-retry');

function registerWorkspace({ getChosenFolder }) {
  const prepared = new Map();
  const textExtensions = new Set(['txt', 'md', 'csv', 'json']);
  ipcMain.handle('fluffy:clipboard:read', async () => {
    const text = await clipboard.readText();
    if (!text) throw new Error('The clipboard has no text.');
    return text.slice(0, 160000);
  });
  ipcMain.handle('fluffy:clipboard:write', async (_event, text) => {
    if (typeof text !== 'string' || !text || text.length > 160000) throw new Error('Provide up to 160,000 characters of text.');
    await clipboard.writeText(text);
    return { characters: text.length };
  });
  function fileName(value) {
    const name = String(value || '').trim();
    if (!name || name.length > 120 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
      throw new Error('Use a simple Windows file name with an extension.');
    }
    return name;
  }
  async function info(file) {
    try { return await fs.lstat(file); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  function expire() {
    for (const [id, item] of prepared) if (Date.now() - item.createdAt > 5 * 60000) prepared.delete(id);
  }
  ipcMain.handle('fluffy:workspace:prepare-write', async (_event, input) => {
    expire();
    const folder = getChosenFolder();
    if (!folder) throw new Error('Choose a working folder first.');
    const name = fileName(input?.name), file = path.join(folder, name);
    const extension = path.extname(name).slice(1).toLowerCase();
    const stat = await info(file);
    if (stat && !stat.isFile()) throw new Error('The destination is not a regular file.');
    let content, preview, before = null, artifact = null;
    if (input.type === 'text') {
      if (!textExtensions.has(extension)) throw new Error('Text files must use .txt, .md, .csv, or .json.');
      if (typeof input.content !== 'string' || input.content.length > 160000) throw new Error('Text must be at most 160,000 characters.');
      content = input.content;
      if (extension === 'json') {
        try { JSON.parse(content); } catch { throw new Error('The proposed JSON is invalid.'); }
      }
      if (stat) {
        if (stat.size > 640000) throw new Error('The existing file is too large to replace here.');
        before = await fs.readFile(file, 'utf8');
        if (before.length > 160000) throw new Error('The existing file is too large to replace here.');
      }
      preview = content;
    } else if (input.type === 'artifact') {
      if (!Object.hasOwn(artifactFormats, input.artifact?.kind)) throw new Error('Choose a document, presentation, or spreadsheet.');
      artifact = normalizeArtifact(input.artifact);
      if (!artifactFormats[artifact.kind].includes(extension)) throw new Error('The file extension does not match the artifact.');
      if (stat) throw new Error('That file already exists. Choose a new name for the exported artifact.');
      preview = JSON.stringify(artifact, null, 2);
    } else throw new Error('Choose a text file or an exported artifact.');
    const id = randomUUID();
    prepared.set(id, { file, name, content, artifact, extension, before, createdAt: Date.now() });
    return { id, name, folder, replacing: before !== null, before, preview };
  });
  ipcMain.handle('fluffy:workspace:commit-write', async (_event, id) => {
    expire();
    const item = prepared.get(String(id)); prepared.delete(String(id));
    if (!item) throw new Error('The file preview expired. Prepare it again.');
    const stat = await info(item.file);
    const expected = item.artifact ? await renderArtifact(item.artifact, item.extension) : Buffer.from(item.content, 'utf8');
    if (item.before !== null) {
      if (!stat?.isFile() || await fs.readFile(item.file, 'utf8') !== item.before) {
        throw new Error('The file changed after the preview. Read it again before replacing it.');
      }
      const temporary = item.file + '.' + randomUUID() + '.tmp';
      try {
        await fs.writeFile(temporary, expected, { flag: 'wx' });
        await renameWithRetry(temporary, item.file);
      } finally {
        try { await fs.rm(temporary, { force: true }); } catch {}
      }
    } else {
      await fs.writeFile(item.file, expected, { flag: 'wx' });
    }
    // Verify the actual bytes after the write. A failed check leaves the outcome uncertain.
    let actual;
    try {
      const saved = await info(item.file);
      if (!saved?.isFile() || saved.size !== expected.length) throw new Error('File changed.');
      actual = await fs.readFile(item.file);
    }
    catch { throw new Error('The file was written, but its contents could not be verified. Inspect it before retrying.'); }
    if (!actual.equals(expected)) throw new Error('The file was written, but its contents changed before verification. Inspect it before retrying.');
    return { name: item.name, replaced: item.before !== null, verified: true, bytes: actual.length };
  });
  ipcMain.on('fluffy:workspace:discard-write', (_event, id) => prepared.delete(String(id)));
}
module.exports = { registerWorkspace };
