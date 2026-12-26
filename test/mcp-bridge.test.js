'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { defaultMcpEndpoint, resolveMcpEndpoint, createMcpBridgeServer, McpBridgeClient } = require('../mcp-bridge');

test('MCP pipe name is per Windows user and validates an explicit endpoint', () => {
  const first = defaultMcpEndpoint({ platform: 'win32', username: 'student', home: 'C:\\Users\\student' });
  assert.equal(first, defaultMcpEndpoint({ platform: 'win32', username: 'student', home: 'C:\\Users\\student' }));
  assert.notEqual(first, defaultMcpEndpoint({ platform: 'win32', username: 'other', home: 'C:\\Users\\other' }));
  assert.match(first, /^\\\\\.\\pipe\\fluffy-scold-mcp-[a-f0-9]{24}$/);
  assert.equal(resolveMcpEndpoint({ platform: 'win32', env: { SCOLD_MCP_PIPE_NAME: '\\\\.\\pipe\\scold-test' } }), '\\\\.\\pipe\\scold-test');
  assert.throws(() => resolveMcpEndpoint({ platform: 'win32', env: { SCOLD_MCP_PIPE_NAME: '\\\\.\\pipe\\bad name' } }), /invalid/);
});

test('MCP named-pipe bridge validates requests and returns concurrent structured replies', async () => {
  const endpoint = `\\\\.\\pipe\\scold-test-${process.pid}-${randomUUID()}`;
  const token = 'a'.repeat(43);
  let dispatchCount = 0;
  const server = createMcpBridgeServer({ endpoint, dispatch: async (method, params) => {
    dispatchCount++;
    if (method === 'tasks.get' && params.fail) throw new Error('controlled bridge failure');
    if (method !== 'tasks.get') throw new Error('unknown method');
    await new Promise(resolve => setTimeout(resolve, params.delay || 0));
    return { value: params.value };
  }, token, allowedScopes: ['read'] });
  await server.listen();
  const client = new McpBridgeClient({ endpoint, token, scopes: ['read'], timeoutMs: 3000 });
  const badToken = new McpBridgeClient({ endpoint, token: 'b'.repeat(43), scopes: ['read'], timeoutMs: 3000 });
  const badScope = new McpBridgeClient({ endpoint, token, scopes: ['task'], timeoutMs: 3000 });
  const noToken = new McpBridgeClient({ endpoint, timeoutMs: 3000 });
  try {
    const results = await Promise.all([
      client.request('tasks.get', { value: 'first', delay: 5 }),
      client.request('tasks.get', { value: 'second', delay: 1 })
    ]);
    assert.deepEqual(results, [{ value: 'first' }, { value: 'second' }]);
    await assert.rejects(client.request('tasks.get', { fail: true }), error => error.code === 'OPERATION_FAILED' && /controlled bridge failure/.test(error.message));
    await assert.rejects(client.request('unknown'), error => error.code === 'UNKNOWN_OPERATION' && /Unknown Scold bridge operation/.test(error.message));
    await assert.rejects(badToken.request('tasks.get'), error => error.code === 'AUTHENTICATION_FAILED' && /authentication failed/.test(error.message));
    await assert.rejects(noToken.request('tasks.get'), error => error.code === 'AUTHENTICATION_FAILED');
    await assert.rejects(badScope.request('tasks.submit'), error => error.code === 'PERMISSION_DENIED' && error.details.requiredScope === 'task');
    assert.equal(dispatchCount, 3);
  } finally {
    client.close(); badToken.close(); badScope.close(); noToken.close();
    await server.close();
  }
});
