'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const handlers = new Map();
const electron = {
  ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
  safeStorage: {
    encryptStringAsync: async value => Buffer.from('fixture:' + value),
    decryptStringAsync: async bytes => ({ result: bytes.toString().slice(8) })
  },
  app: { isReady: () => false }, net: { fetch: async () => { throw new Error('unexpected Electron network call'); } }
};
const load = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electron;
  return load.call(this, request, parent, isMain);
};
let connectors;
try { connectors = require('../connectors'); }
finally { Module._load = load; }

test('connector read and write builders use fixed HTTPS service endpoints', () => {
  const reads = {
    outlook: { query: 'project' }, onedrive: { query: 'notes' }, teams: { teamId: 'team-1' },
    slack: { query: 'release' }, notion: { query: 'meeting' }, dropbox: { query: 'report' }
  };
  for (const name of connectors.names) {
    const request = connectors.connectorRequest(name, 'read', reads[name]);
    assert.equal(new URL(request.url).protocol, 'https:');
    assert.equal(new URL(request.url).hostname, {
      outlook: 'graph.microsoft.com', onedrive: 'graph.microsoft.com', teams: 'graph.microsoft.com',
      slack: 'slack.com', notion: 'api.notion.com', dropbox: 'api.dropboxapi.com'
    }[name]);
  }
  const writes = [
    ['outlook', { subject: 'Status', text: 'Ready', to: 'user@example.test' }],
    ['onedrive', { filename: 'report.txt', text: 'Ready' }],
    ['teams', { teamId: 'team-1', channelId: 'channel-1', text: 'Ready' }],
    ['slack', { channelId: 'C123', text: 'Ready' }],
    ['notion', { databaseId: 'db-1', title: 'Status' }],
    ['dropbox', { filename: 'report.txt', text: 'Ready' }]
  ];
  for (const [name, args] of writes) {
    const request = connectors.connectorRequest(name, 'write', args);
    assert.equal(new URL(request.url).protocol, 'https:');
    assert.ok(request.body);
  }
});

test('connector writes reject missing targets, path traversal and malformed identifiers', () => {
  assert.throws(() => connectors.connectorRequest('unknown', 'read', {}), /Unknown connector/);
  assert.throws(() => connectors.connectorRequest('slack', 'delete', {}), /Unknown connector/);
  assert.throws(() => connectors.connectorRequest('slack', 'write', { channelId: 'C1/../x', text: 'Hi' }), /Invalid channel ID/);
  assert.throws(() => connectors.connectorRequest('teams', 'write', { teamId: 'team-1', channelId: '', text: 'Hi' }), /channel ID is required/);
  assert.throws(() => connectors.connectorRequest('notion', 'write', { databaseId: '../private', title: 'Hi' }), /Invalid database ID/);
  assert.throws(() => connectors.connectorRequest('dropbox', 'write', { filename: '../private.txt', text: 'Hi' }), /simple \.txt file name/);
});

test('connector IPC uses the encrypted token and reports HTTP errors without token contents', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-connector-test-'));
  const originalFetch = global.fetch;
  const calls = [];
  let status = 200;
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: status < 400, status, text: async () => JSON.stringify({ ok: true, messages: [] }) };
  };
  try {
    connectors.registerConnectors(directory);
    await handlers.get('fluffy:connectors:save')({}, 'slack', 'fixture-secret-token');
    assert.deepEqual(handlers.get('fluffy:connectors:list')(), ['slack']);
    const result = await handlers.get('fluffy:connectors:run')({}, 'slack', 'read', { query: 'release' });
    assert.deepEqual(JSON.parse(result), { ok: true, messages: [] });
    assert.equal(calls[0].options.headers.Authorization, 'Bearer fixture-secret-token');
    assert.match(calls[0].url, /^https:\/\/slack\.com\//);
    status = 401;
    await assert.rejects(handlers.get('fluffy:connectors:run')({}, 'slack', 'read', { query: 'release' }), error => {
      assert.match(error.message, /HTTP 401/);
      assert.doesNotMatch(error.message, /fixture-secret-token/);
      return true;
    });
  } finally {
    global.fetch = originalFetch;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
