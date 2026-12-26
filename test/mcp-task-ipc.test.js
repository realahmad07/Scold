'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMcpTaskUpdates } = require('../mcp-task-ipc');
const { McpTaskManager } = require('../mcp-task-manager');

test('MCP task updates accept only the Scold agent renderer and persist completion', async () => {
  let handler;
  const ipcMain = { handle: (channel, callback) => { assert.equal(channel, 'fluffy:mcp:task-update'); handler = callback; } };
  const agentWindow = { webContents: {} };
  const tasks = new McpTaskManager({ start: () => true });
  const task = tasks.submit('Smoke task');
  registerMcpTaskUpdates(ipcMain, { getWindow: () => agentWindow, getTaskManager: () => tasks });
  assert.throws(() => handler({ sender: {} }, { taskId: task.taskId, status: 'completed' }), /Only the Scold agent window/);
  const updated = await handler({ sender: agentWindow.webContents }, { taskId: task.taskId, status: 'completed', result: 'Verified.' });
  assert.equal(updated.taskId, task.taskId);
  assert.equal(updated.status, 'completed');
  assert.equal(updated.result, 'Verified.');
  assert.ok(updated.updatedAt >= task.updatedAt);
  assert.equal(tasks.get(task.taskId).status, 'completed');
});

test('MCP task updates reject missing windows and invalid states', () => {
  let handler;
  const ipcMain = { handle: (_channel, callback) => { handler = callback; } };
  const tasks = new McpTaskManager({ start: () => true });
  const task = tasks.submit('Smoke task');
  let agentWindow = { webContents: {} };
  registerMcpTaskUpdates(ipcMain, { getWindow: () => agentWindow, getTaskManager: () => tasks });
  assert.throws(() => handler({ sender: agentWindow.webContents }, { taskId: task.taskId, status: 'unknown' }), /Unknown MCP task status/);
  agentWindow = null;
  assert.throws(() => handler({ sender: {} }, { taskId: task.taskId, status: 'completed' }), /Only the Scold agent window/);
});
