'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');

function workspaceHarness(folder) {
  const handlers = new Map();
  let clipboardText = 'initial clipboard';
  const electron = {
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => handlers.set(name, fn) },
    clipboard: {
      readText: () => clipboardText,
      writeText: value => { clipboardText = value; }
    }
  };
  const artifactFormats = { document: ['txt', 'md', 'docx', 'pdf'], presentation: ['pptx'], spreadsheet: ['xlsx'] };
  const originalLoad = Module._load;
  const resolved = require.resolve('../workspace');
  delete require.cache[resolved];
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return electron;
    if (request === './artifacts' && parent?.filename === resolved) return {
      artifactFormats,
      normalizeArtifact: value => value,
      renderArtifact: async () => Buffer.from('artifact')
    };
    return originalLoad.call(this, request, parent, isMain);
  };
  try { require('../workspace').registerWorkspace({ getChosenFolder: () => folder }); }
  finally { Module._load = originalLoad; }
  return {
    handlers,
    read: () => handlers.get('fluffy:clipboard:read')({}, undefined),
    write: value => handlers.get('fluffy:clipboard:write')({}, value),
    prepare: value => handlers.get('fluffy:workspace:prepare-write')({}, value),
    commit: id => handlers.get('fluffy:workspace:commit-write')({}, id)
  };
}

async function withFolder(run) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scold-workspace-'));
  try { await run(folder, workspaceHarness(folder)); }
  finally { await fs.rm(folder, { recursive: true, force: true }); }
}

test('workspace preview replaces only the file version that was reviewed', async () => withFolder(async (folder, workspace) => {
  const file = path.join(folder, 'notes.txt');
  await fs.writeFile(file, 'before');
  const preview = await workspace.prepare({ name: 'notes.txt', type: 'text', content: 'after' });
  assert.equal(preview.replacing, true);
  assert.equal(preview.before, 'before');
  assert.deepEqual(await workspace.commit(preview.id), { name: 'notes.txt', replaced: true, verified: true, bytes: 5 });
  assert.equal(await fs.readFile(file, 'utf8'), 'after');
}));

test('workspace reports an uncertain outcome when readback differs after a write', async () => withFolder(async (folder, workspace) => {
  const file = path.join(folder, 'new.txt');
  const preview = await workspace.prepare({ name: 'new.txt', type: 'text', content: 'expected' });
  const originalRead = fs.readFile;
  fs.readFile = async (target, ...args) => String(target) === file ? Buffer.from('changed') : originalRead(target, ...args);
  try { await assert.rejects(workspace.commit(preview.id), /changed before verification/); }
  finally { fs.readFile = originalRead; }
  assert.equal(await fs.readFile(file, 'utf8'), 'expected');
  await assert.rejects(workspace.commit(preview.id), /expired/);
}));

test('workspace refuses to overwrite a file changed after its preview', async () => withFolder(async (folder, workspace) => {
  const file = path.join(folder, 'notes.txt');
  await fs.writeFile(file, 'before');
  const preview = await workspace.prepare({ name: 'notes.txt', type: 'text', content: 'agent version' });
  await fs.writeFile(file, 'user update');
  await assert.rejects(workspace.commit(preview.id), /file changed after the preview/i);
  assert.equal(await fs.readFile(file, 'utf8'), 'user update');
}));

test('failed staged replacement leaves the existing file intact and removes its temporary file', async () => withFolder(async (folder, workspace) => {
  const file = path.join(folder, 'notes.txt');
  await fs.writeFile(file, 'safe original');
  const preview = await workspace.prepare({ name: 'notes.txt', type: 'text', content: 'replacement' });
  const originalWriteFile = fs.writeFile;
  fs.writeFile = async (target, ...args) => {
    if (String(target).endsWith('.tmp')) throw new Error('simulated disk-full failure');
    return originalWriteFile(target, ...args);
  };
  try { await assert.rejects(workspace.commit(preview.id), /simulated disk-full failure/); }
  finally { fs.writeFile = originalWriteFile; }
  assert.equal(await fs.readFile(file, 'utf8'), 'safe original');
  assert.deepEqual(await fs.readdir(folder), ['notes.txt']);
}));

test('workspace rejects unsafe names and invalid JSON before creating a file', async () => withFolder(async (folder, workspace) => {
  await assert.rejects(workspace.prepare({ name: '../escape.txt', type: 'text', content: 'x' }), /simple Windows file name/i);
  await assert.rejects(workspace.prepare({ name: 'settings.json', type: 'text', content: '{broken' }), /proposed JSON is invalid/i);
  assert.deepEqual(await fs.readdir(folder), []);
}));

test('clipboard writes enforce bounds and reads return text', async () => withFolder(async (_folder, workspace) => {
  assert.equal(await workspace.read(), 'initial clipboard');
  assert.deepEqual(await workspace.write('copied text'), { characters: 11 });
  assert.equal(await workspace.read(), 'copied text');
  await assert.rejects(workspace.write('x'.repeat(160001)), /up to 160,000 characters/i);
}));
