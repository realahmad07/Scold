'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { AgentState } = require('../agent-state');
const { McpTaskManager } = require('../mcp-task-manager');
const { validateWork, runParallelAnalysis } = require('../parallel-analysis');
const { frameDifference, watchSelectedFrame } = require('../frame-observer');
const { recoveryAdvice } = require('../recovery-policy');

test('memory and task state survive reopening without changing other collections', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-state-test-'));
  try {
    const file = path.join(dir, 'state.json'), state = new AgentState(file);
    const memory = state.put('memory', { text: 'Use concise replies', enabled: true });
    const reopened = new AgentState(file);
    assert.match(reopened.context('Use concise replies'), /concise/);
    reopened.remove('memory', memory.id);
    assert.equal(new AgentState(file).context(), '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('agent state retries short Windows rename locks when replacing persisted data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-state-lock-test-'));
  const file = path.join(dir, 'state.json'), state = new AgentState(file);
  state.put('memory', { text: 'First item' });
  const realRename = fs.renameSync;
  let blocked = 0;
  fs.renameSync = (source, target) => {
    if (target === file && blocked++ < 2) { const error = Error('Temporary Windows file lock'); error.code = 'EPERM'; throw error; }
    return realRename(source, target);
  };
  try {
    state.put('memory', { text: 'Second item' });
    assert.equal(blocked, 3);
    assert.match(new AgentState(file).context('Second item'), /Second item/);
  } finally {
    fs.renameSync = realRename;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('MCP task history persists in agent state and is safely interrupted after restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-mcp-state-test-'));
  const file = path.join(dir, 'state.json');
  const bind = state => new McpTaskManager({ initialTasks: state.data.mcpTasks,
    start: () => true, onChange: tasks => { state.data.mcpTasks = tasks; state.save(); } });
  try {
    const state = new AgentState(file), manager = bind(state);
    const task = manager.submit('Prepare a report.');
    manager.update({ taskId: task.taskId, status: 'executing' });
    const reopened = new AgentState(file), resumed = bind(reopened);
    assert.equal(resumed.get(task.taskId).status, 'interrupted');
    assert.match(resumed.get(task.taskId).result, /restarted while this task was running/);
    assert.equal(reopened.data.mcpTasks.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('parallel analysis respects dependencies, failure and cancellation', async () => {
  const tasks = [{ id: 'a', prompt: 'first' }, { id: 'b', prompt: 'second', dependsOn: ['a'] },
    { id: 'c', prompt: 'third' }];
  const order = [];
  const result = await runParallelAnalysis(tasks, async (job, deps) => { order.push(job.id); return job.id + deps.length; });
  assert.ok(order.indexOf('a') < order.indexOf('b'));
  assert.equal(result[1].result, 'b1');
  const failed = await runParallelAnalysis(tasks, async job => { if (job.id === 'a') throw Error('failed'); return 'ok'; });
  assert.equal(failed[1].ok, false);
  assert.throws(() => validateWork([{ id: 'a', prompt: 'a', dependsOn: ['b'] }, { id: 'b', prompt: 'b', dependsOn: ['a'] }]), /cycle/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(runParallelAnalysis(tasks, async () => '', controller.signal), /cancelled/);
});
test('frame comparison detects meaningful changes and watcher stops', async () => {
  assert.equal(frameDifference([0, 0], [0, 40]), .5);
  assert.equal(frameDifference(null, []), null);
  const reason = await new Promise((resolve, reject) => {
    const stop = watchSelectedFrame([0, 0], async () => [100, 100], value => {
      clearTimeout(timeout); stop(); resolve(value);
    }, 5);
    const timeout = setTimeout(() => { stop(); reject(Error('Watcher did not notify')); }, 2000);
  });
  assert.equal(reason, 'changed');
});
test('recovery distinguishes reads from uncertain actions', () => {
  assert.equal(recoveryAdvice({ tool: 'browser_read_page' }, Error('timeout')).retry, true);
  assert.equal(recoveryAdvice({ tool: 'write_folder_file' }, Error('timeout')).uncertain, true);
  assert.equal(recoveryAdvice({ tool: 'browser_tabs', args: { action: 'close' } }, Error('timeout')).retry, false);
});
test('cloud computer accepts bounded read-only browser steps', () => {
  const ctx = vm.createContext({ scoldRequired: (x) => String(x), scoldText: String, URL });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../cloud/apps-script/Computer.gs'), 'utf8'), ctx);
  assert.equal(ctx.scoldComputerSteps([{ type: 'navigate', url: 'https://example.org' }])[0].type, 'navigate');
  assert.throws(() => ctx.scoldComputerSteps([{ type: 'navigate', url: 'http://127.0.0.1' }]), /public HTTP or HTTPS/);
  assert.throws(() => ctx.scoldComputerSteps([{ type: 'navigate', url: 'http://localhost' }]), /public HTTP or HTTPS/);
  assert.throws(() => ctx.scoldComputerSteps([{ type: 'submit' }]), /Unsupported/);
});
