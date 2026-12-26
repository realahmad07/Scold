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
  const server = createMcpBridgeServer({ endpoint, dispatch: async (method, params) => {
    if (method === 'fail') throw new Error('controlled bridge failure');
    if (method !== 'echo') throw new Error('unknown method');
    await new Promise(resolve => setTimeout(resolve, params.delay || 0));
    return { value: params.value };
  } });
  await server.listen();
  const client = new McpBridgeClient({ endpoint, timeoutMs: 3000 });
  try {
    const results = await Promise.all([
      client.request('echo', { value: 'first', delay: 5 }),
      client.request('echo', { value: 'second', delay: 1 })
    ]);
    assert.deepEqual(results, [{ value: 'first' }, { value: 'second' }]);
    await assert.rejects(client.request('fail'), /controlled bridge failure/);
    await assert.rejects(client.request('unknown'), /unknown method/);
  } finally {
    client.close();
    await server.close();
  }
});
