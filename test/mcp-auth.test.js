'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { defaultScopes, defaultUserDataDirectory, resolveMcpAccessPath, readOrCreateMcpAccess } = require('../mcp-auth');

test('MCP access path follows the Windows Scold profile and supports an explicit absolute path', () => {
  assert.equal(defaultUserDataDirectory({ platform: 'win32', home: 'C:\\Users\\student', env: { APPDATA: 'C:\\Users\\student\\AppData\\Roaming' } }),
    'C:\\Users\\student\\AppData\\Roaming\\fluffy-scold');
  assert.equal(resolveMcpAccessPath({ platform: 'win32', env: { SCOLD_APP_USER_DATA: 'D:\\ScoldData' } }), 'D:\\ScoldData\\mcp-access.json');
  assert.equal(resolveMcpAccessPath({ platform: 'win32', env: { SCOLD_MCP_ACCESS_FILE: 'D:\\Private\\access.json' } }), 'D:\\Private\\access.json');
  assert.throws(() => resolveMcpAccessPath({ platform: 'win32', env: { SCOLD_MCP_ACCESS_FILE: 'relative.json' } }), /absolute/);
});

test('MCP access creates and reuses a random user token with least-privilege defaults', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-mcp-auth-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'mcp-access.json');
  const first = readOrCreateMcpAccess(filePath), second = readOrCreateMcpAccess(filePath);
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.token, 'x'.repeat(43));
  assert.deepEqual(first.scopes, [...defaultScopes]);
  assert.deepEqual(second, first);
  assert.deepEqual(JSON.parse(fs.readFileSync(filePath, 'utf8')), first);
});

test('MCP access rejects malformed, oversized and unknown-scope configuration', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-mcp-auth-bad-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'mcp-access.json');
  fs.writeFileSync(filePath, '{bad');
  assert.throws(() => readOrCreateMcpAccess(filePath), /valid JSON/);
  fs.writeFileSync(filePath, JSON.stringify({ version: 1, token: 'x'.repeat(43), scopes: ['admin'] }));
  assert.throws(() => readOrCreateMcpAccess(filePath), /invalid token or permission scope/);
});
