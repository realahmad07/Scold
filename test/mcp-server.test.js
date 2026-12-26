'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { McpTaskManager } = require('../mcp-task-manager');
const { registerScoldMcpTools } = require('../mcp-server');
const { McpBridgeError } = require('../mcp-bridge');

function fixture() {
  const started = [], cancelled = [], requests = [];
  const tasks = new McpTaskManager({ start: task => { started.push(task); return true; }, cancel: id => cancelled.push(id) });
  const tools = new Map();
  const server = { registerTool: (name, config, handler) => tools.set(name, { config, handler }) };
  const bridge = { request: async (method, params) => {
    requests.push({ method, params });
    if (method === 'tasks.submit') return tasks.submit(params.prompt, params.mode);
    if (method === 'tasks.get') return tasks.get(params.taskId);
    if (method === 'tasks.list') return tasks.list(params.limit);
    if (method === 'tasks.cancel') return tasks.cancel(params.taskId);
    if (method === 'skills.list') return [{ name: 'Weekly report', kind: 'windows', hasWorkflow: true }];
    if (method === 'skills.run') return tasks.submit('/skill ' + params.name + ' -- ' + JSON.stringify(params.inputs), params.mode);
    if (method === 'apps.search') return [{ id: 'fixture', name: params.query + ' Editor' }];
    if (method === 'desktop.windows') return [{ id: 'window:1:test', name: 'Notepad' }];
    if (method === 'desktop.capture-window') return { name: 'Notepad', width: 1024, height: 640,
      mimeType: 'image/jpeg', data: 'YWJj', capturedAt: 123 };
    throw new Error('Unknown fixture operation.');
  } };
  registerScoldMcpTools(server, bridge);
  return { tasks, started, cancelled, requests, tools };
}

test('MCP task manager bounds prompts, serializes work and preserves cancellation state', () => {
  let now = 100;
  const started = [], cancelled = [];
  const tasks = new McpTaskManager({ now: () => now, start: task => { started.push(task); return true; }, cancel: id => cancelled.push(id) });
  assert.throws(() => tasks.submit(''), /between 1 and 8,000/);
  assert.throws(() => tasks.submit('x'.repeat(8001)), /between 1 and 8,000/);
  assert.throws(() => tasks.submit('do this', 'act'), /Ask first or Plan only/);
  const task = tasks.submit('Open Excel and summarize the workbook.');
  assert.equal(task.status, 'queued'); assert.equal(task.mode, 'ask');
  assert.deepEqual(started[0], { taskId: task.taskId, prompt: 'Open Excel and summarize the workbook.', mode: 'ask' });
  assert.throws(() => tasks.submit('A second task'), /already has an MCP task/);
  now++;
  tasks.update({ taskId: task.taskId, status: 'waiting_for_approval' });
  assert.equal(tasks.cancel(task.taskId).status, 'cancel_requested');
  assert.deepEqual(cancelled, [task.taskId]);
  assert.equal(tasks.update({ taskId: task.taskId, status: 'executing' }).status, 'cancel_requested');
  assert.equal(tasks.update({ taskId: task.taskId, status: 'paused', result: 'Stopped at checkpoint.' }).status, 'paused');
});

test('MCP task history survives restart and active tasks become interrupted without replay', () => {
  let now = 100;
  let saved = [];
  const starts = [];
  const tasks = new McpTaskManager({ now: () => now, start: task => { starts.push(task); return true; },
    onChange: snapshot => { saved = snapshot; } });
  const done = tasks.submit('Summarize the release notes.');
  tasks.update({ taskId: done.taskId, status: 'completed', result: 'Summary verified.' });
  now++;
  const active = tasks.submit('Prepare a report from the selected workbook.');
  tasks.update({ taskId: active.taskId, status: 'executing' });
  assert.equal(saved.some(row => Object.hasOwn(row, 'prompt')), false);

  const recoveredStarts = [];
  const recovered = new McpTaskManager({ initialTasks: saved, now: () => now + 1,
    start: task => { recoveredStarts.push(task); return true; }, onChange: snapshot => { saved = snapshot; } });
  assert.equal(recoveredStarts.length, 0);
  assert.deepEqual(recovered.get(done.taskId), { ...done, status: 'completed', updatedAt: now - 1, result: 'Summary verified.' });
  assert.equal(recovered.get(active.taskId).status, 'interrupted');
  assert.match(recovered.get(active.taskId).result, /restarted while this task was running/);
  assert.equal(starts.length, 2);
});

test('MCP tools expose safe task, workflow, app and open-window operations', async () => {
  const { tasks, started, requests, tools } = fixture();
  assert.deepEqual([...tools.keys()], ['scold_submit_task', 'scold_open_app', 'scold_browser_task', 'scold_file_task',
    'scold_desktop_task', 'scold_observe_desktop', 'scold_get_task_status', 'scold_list_tasks', 'scold_cancel_task',
    'scold_list_skills', 'scold_run_skill', 'scold_search_apps', 'scold_list_windows', 'scold_capture_screenshot']);
  assert.equal(tools.get('scold_submit_task').config.annotations.readOnlyHint, false);
  assert.equal(tools.get('scold_list_windows').config.annotations.readOnlyHint, true);
  assert.equal(tools.get('scold_desktop_task').handler instanceof Function, true);
  assert.throws(() => tools.get('scold_submit_task').config.inputSchema.parse({ prompt: 'x', mode: 'act' }));
  assert.throws(() => tools.get('scold_submit_task').config.inputSchema.parse({ prompt: '' }));
  const submitted = await tools.get('scold_submit_task').handler({ prompt: 'Check my calendar.' });
  const task = JSON.parse(submitted.content[0].text);
  assert.equal(task.status, 'queued'); assert.equal(task.mode, 'ask');
  assert.equal(started[0].mode, 'ask');
  tasks.update({ taskId: task.taskId, status: 'completed', result: 'The calendar is clear.' });
  assert.match((await tools.get('scold_get_task_status').handler({ taskId: task.taskId })).content[0].text, /calendar is clear/);
  assert.match((await tools.get('scold_list_tasks').handler({ limit: 5 })).content[0].text, /completed/);
  const skills = await tools.get('scold_list_skills').handler({});
  assert.match(skills.content[0].text, /Weekly report/);
  const skillTask = await tools.get('scold_run_skill').handler({ name: 'Weekly report', inputs: { week: 'this week' } });
  const skillTaskValue = JSON.parse(skillTask.content[0].text);
  assert.equal(skillTaskValue.status, 'queued');
  assert.deepEqual(requests.at(-1), { method: 'skills.run', params: { name: 'Weekly report', inputs: { week: 'this week' }, mode: 'ask' } });
  assert.match((await tools.get('scold_search_apps').handler({ query: 'Notepad' })).content[0].text, /Notepad Editor/);
  assert.match((await tools.get('scold_list_windows').handler({})).content[0].text, /Notepad/);
  const screenshot = await tools.get('scold_capture_screenshot').handler({ windowId: 'window:1:test' });
  assert.deepEqual(screenshot.content.at(-1), { type: 'image', mimeType: 'image/jpeg', data: 'YWJj' });
  assert.equal(screenshot.structuredContent.approved, true);
  assert.deepEqual(requests.at(-1), { method: 'desktop.capture-window', params: { windowId: 'window:1:test' } });
  tasks.update({ taskId: skillTaskValue.taskId, status: 'completed' });
  const desktop = JSON.parse((await tools.get('scold_observe_desktop').handler({ request: 'where the Save button is' })).content[0].text);
  assert.equal(desktop.status, 'queued');
  assert.match(started.at(-1).prompt, /Use the Windows desktop to find and report where the Save button is in the selected app window or display/);
});

test('MCP tools return structured permission errors and validate screenshot results', async () => {
  const tools = new Map();
  const server = { registerTool: (name, config, handler) => tools.set(name, { config, handler }) };
  const bridge = { request: async method => {
    if (method === 'tasks.submit') throw new McpBridgeError('PERMISSION_DENIED', 'Task scope is disabled.',
      { details: { requiredScope: 'task' } });
    if (method === 'desktop.capture-window') return { mimeType: 'text/plain', data: 'not an image' };
    return [];
  } };
  registerScoldMcpTools(server, bridge);
  const denied = await tools.get('scold_submit_task').handler({ prompt: 'Open Notepad', mode: 'ask' });
  assert.equal(denied.isError, true);
  assert.equal(denied.structuredContent.error.code, 'PERMISSION_DENIED');
  assert.deepEqual(denied.structuredContent.error.details, { requiredScope: 'task' });
  const invalid = await tools.get('scold_capture_screenshot').handler({ windowId: 'window:1:test' });
  assert.equal(invalid.isError, true);
  assert.equal(invalid.structuredContent.error.code, 'INVALID_TOOL_RESULT');
});
