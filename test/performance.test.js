'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { requestModel } = require('../model-client');

test('model deadlines stop a stalled request', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  try {
    await assert.rejects(requestModel({ provider: 'local', model: 'fixture' }, '', 'Return JSON',
      [{ role: 'user', content: 'test' }], null, null, { deadlineMs: 25 }), /did not respond within/);
  } finally { globalThis.fetch = original; }
});

test('explicit desktop command routes without a model request', async () => {
  const handlers = new Map();
  const ipcMain = { on: () => {}, handle: (name, fn) => handlers.set(name, fn) };
  const file = path.resolve(__dirname, '..', 'planner.js');
  const mod = new Module(file, module);
  mod.filename = file; mod.paths = Module._nodeModulePaths(path.dirname(file));
  const original = mod.require.bind(mod);
  mod.require = name => name === 'electron' ? { ipcMain } : original(name);
  mod._compile(fs.readFileSync(file, 'utf8'), file);
  mod.exports.registerPlanner({ readSettings: () => ({ provider: 'local', model: 'fixture' }),
    modelKey: async () => { throw new Error('Unexpected model access'); } });
  const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: '/desktop press CTRL+L' });
  assert.equal(JSON.parse(result.output).route, 'desktop');
});
