'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('Notepad launch passes only its fixed AppsFolder identifier to Windows', async () => {
  const handlers = new Map();
  const spawns = [];
  const parserLoads = [];
  const electron = {
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    dialog: {},
    shell: { openPath: async () => '' },
    app: { getPath: () => 'C:\\test-documents' }
  };
  const load = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return electron;
    if (request === 'mammoth' || request === 'exceljs') parserLoads.push(request);
    if (request === 'node:child_process') return {
      spawn: (...args) => { spawns.push(args); return { unref() {} }; }
    };
    return load.call(this, request, parent, isMain);
  };
  try {
    const documents = require('../documents');
    assert.deepEqual(parserLoads, [], 'document parsers should stay unloaded for app-launch requests');
    documents.registerDocuments(() => null);
    const handler = handlers.get('fluffy:files:open-app');
    assert.equal(typeof handler, 'function');

    const result = await handler({}, 'Notepad');

    assert.equal(result.opened, 'notepad');
    assert.deepEqual(spawns, [[
      'explorer.exe',
      ['shell:AppsFolder\\Microsoft.WindowsNotepad_8wekyb3d8bbwe!App'],
      { detached: true, windowsHide: true, stdio: 'ignore' }
    ]]);
  } finally {
    Module._load = load;
    const resolved = require.resolve('../documents');
    delete require.cache[resolved];
  }
});
