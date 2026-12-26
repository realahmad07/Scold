'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { captureApprovedMcpWindow } = require('../mcp-screenshot');

function fixture({ approved = true, secondName = 'Notepad' } = {}) {
  const calls = [];
  const source = { id: 'window:42:abc', name: 'Notepad', thumbnail: { isEmpty: () => false } };
  return {
    calls,
    args: {
      windowId: source.id,
      getSources: async size => { calls.push(['capture', size]); return [{ ...source, name: calls.length > 1 ? secondName : 'Notepad' }]; },
      confirm: async name => { calls.push(['confirm', name]); return approved; },
      preparePreview: image => { assert.equal(image, source.thumbnail); return { dataUrl: 'data:image/jpeg;base64,YWJj', width: 640, height: 400 }; },
      now: () => 1234
    }
  };
}

test('MCP screenshot asks before sharing and returns a bounded fresh image', async () => {
  const { calls, args } = fixture();
  const result = await captureApprovedMcpWindow(args);
  assert.deepEqual(calls, [['capture', { width: 320, height: 200 }], ['confirm', 'Notepad'], ['capture', { width: 1024, height: 640 }]]);
  assert.deepEqual(result, { name: 'Notepad', width: 640, height: 400, mimeType: 'image/jpeg', data: 'YWJj', capturedAt: 1234 });
});

test('MCP screenshot cancellation never captures the high resolution image', async () => {
  const { calls, args } = fixture({ approved: false });
  assert.deepEqual(await captureApprovedMcpWindow(args), { cancelled: true });
  assert.equal(calls.filter(([kind]) => kind === 'capture').length, 1);
});

test('MCP screenshot rejects a window whose title changed after approval', async () => {
  const { args } = fixture({ secondName: 'Different window title' });
  await assert.rejects(captureApprovedMcpWindow(args), /closed or changed/);
});

test('MCP screenshot validates exact window IDs and payload size', async () => {
  const { args } = fixture();
  await assert.rejects(captureApprovedMcpWindow({ ...args, windowId: 'display:0' }), /exact window ID/);
  await assert.rejects(captureApprovedMcpWindow({ ...args, maxDataLength: 2 }), /too large/);
});

test('MCP screenshot refuses Scold windows and unavailable targets', async () => {
  const { args } = fixture();
  await assert.rejects(captureApprovedMcpWindow({ ...args, windowId: 'window:42:missing', getSources: async () => [{ id: 'window:42:missing', name: 'Fluffy Scold' }] }), /no longer available/);
});
