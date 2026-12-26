'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const screenSource = fs.readFileSync(path.join(__dirname, '..', 'screen-agent.js'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const agentSource = fs.readFileSync(path.join(__dirname, '..', 'agent-tools.js'), 'utf8');

test('MCP desktop tasks keep their task ID through window selection, screen approval, and cancellation', () => {
  assert.ok(agentSource.includes("mcpTaskId: run.mcpTask?.taskId || ''"));
  assert.match(appSource, /options\.mcpTaskId \|\| ''/);
  assert.match(screenSource, /status: 'waiting_for_approval', result: 'Preview ready;/);
  assert.match(screenSource, /status: 'planning', result: 'The selected preview was approved/);
  assert.match(screenSource, /status: 'executing'/);
  assert.match(agentSource, /stopScreenTaskOnNavigation\('Task cancelled by the connected MCP client\.'/);
});

test('desktop task completion reports its actual verified outcome to the MCP client', () => {
  const finish = screenSource.match(/function finishScreenTask\(task, message, mood = 'idle'\) \{[\s\S]*?\n\}/)?.[0];
  const invalidate = screenSource.match(/function invalidateScreenRound\(task\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(finish, 'finishScreenTask should be defined');
  assert.ok(invalidate, 'screen round invalidation should be defined');
  const updates = [];
  const context = vm.createContext({
    activeScreenTask: null,
    activeSpaceId: 'personal',
    window: { fluffy: { updateMcpTask: async update => updates.push(update), discardDesktopPreview() {},
      agentState: async () => {} } },
    clearScreenTaskCheckpoint() {}, setAgentMood() {}, persistAgentThread() {},
    voiceConversationActive: () => false, document: { createElement: () => ({ append() {} }) }
  });
  vm.runInContext(invalidate + '\n' + finish, context);
  const task = { mcpTaskId: 'mcp-test-task', taskId: 'mcp-test-task', mode: 'ask', answer: { textContent: '', append() {} }, progress: [] };
  context.finishScreenTask(task, 'The requested window change was verified.', 'happy');
  assert.equal(updates[0].taskId, 'mcp-test-task');
  assert.equal(updates[0].status, 'completed');
  assert.match(updates[0].result, /verified/);
});
