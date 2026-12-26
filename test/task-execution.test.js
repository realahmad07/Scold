'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'agent-tools.js'), 'utf8');

function element() {
  return {
    children: [], dataset: {}, textContent: '', classList: { add() {}, remove() {} },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; }, remove() {}
  };
}
function harness(plans, browserResult = {}) {
  const calls = { plans: [], artifacts: [], browser: [], apps: [], checkpoints: [], replies: [], cancelled: [], metrics: [], mcpUpdates: [] };
  const context = vm.createContext({
    ScoldTaskStateMachine: require('../task-state-machine'),
    ScoldEvidence: require('../outcome-evidence'),
    setTimeout,
    document: { createElement: element, createTextNode: text => ({ textContent: text }) },
    window: { crypto: { randomUUID: () => 'test-task' }, fluffy: {
      planTask: async payload => {
        calls.plans.push(payload);
        if (!plans.length) throw Error('Unexpected extra model call');
        const plan = plans.shift();
        return { output: JSON.stringify(plan), provider: 'test' };
      },
      cancelAgentTask: id => calls.cancelled.push(id),
      agentState: async (action, collection, value) => {
        if (action === 'save' && collection === 'taskMetrics') calls.metrics.push(value);
      },
      updateMcpTask: async update => calls.mcpUpdates.push(update),
      browserAction: async action => { calls.browser.push(action); return browserResult; },
      openApp: async name => { calls.apps.push(name); return { opened: name }; }
    } },
    $: () => ({ value: 'tools' }), activeSpaceId: 'personal',
    isLocalOfficeCommand: () => false, getActiveSpaceContext: () => '',
    createArtifactCard: (_answer, artifact) => calls.artifacts.push(artifact),
    setAgentMood() {}, persistAgentThread() {}, speakAgentReply: text => calls.replies.push(text)
  });
  vm.runInContext(source, context);
  context.saveAgentTaskCheckpoint = (_run, state) => { calls.checkpoints.push(state); return {}; };
  context.clearAgentTaskCheckpoint = () => calls.checkpoints.push('cleared');
  context.reviewObservation = async () => true;
  const run = (prompt = 'Test task') => vm.runInContext("runAgentTask(testPrompt, [], testAnswer, 'act')", Object.assign(context, { testAnswer: element(), testPrompt: prompt }));
  return { context, calls, run };
}
const plan = (steps, more = {}) => ({ route: 'tools', reply: 'Working', steps, continue: false, ...more });
const chat = { route: 'chat', reply: 'Finished', steps: [], continue: false };

test('a completed artifact needs one planning call', async () => {
  for (const artifact of [
    { kind: 'document', title: 'Notes', body: 'A note' },
    { kind: 'presentation', title: 'Slides', slides: [{ title: 'Intro', bullets: ['One'] }] },
    { kind: 'spreadsheet', title: 'Table', rows: [['Name'], ['A']] }
  ]) {
    const h = harness([plan([{ tool: 'create_artifact', args: artifact }])]);
    await h.run('Create a ' + artifact.kind + ' titled ' + artifact.title);
    assert.equal(h.calls.plans.length, 1);
    assert.equal(h.calls.artifacts.length, 1);
    assert.ok(h.calls.checkpoints.includes('cleared'));
  }
});

test('completed task state is recorded as completed in benchmark metrics', async () => {
  const h = harness([plan([{ tool: 'create_artifact', args: {
    kind: 'document', title: 'Verified notes', body: 'A useful summary.'
  } }])]);
  await h.run('Create a document titled Verified notes');
  assert.equal(h.calls.metrics.length, 1);
  assert.equal(h.calls.metrics[0].status, 'completed');
  assert.equal(h.calls.metrics[0].kind, 'tools');
});

test('MCP task execution reports visible progress and the final Scold result', async () => {
  const h = harness([chat]);
  await vm.runInContext("runAgentTask('Check the task.', [], testAnswer, 'ask', null, null, null, {taskId:'mcp-test-task'})",
    Object.assign(h.context, { testAnswer: element() }));
  assert.ok(h.calls.mcpUpdates.some(update => update.status === 'planning'));
  assert.equal(h.calls.mcpUpdates.at(-1).status, 'completed');
  assert.match(h.calls.mcpUpdates.at(-1).result, /Finished/);
  assert.equal(h.calls.mcpUpdates.filter(update => ['completed', 'failed', 'paused', 'planned'].includes(update.status)).length, 1);
});

test('verified playback ends immediately, unverified playback replans', async () => {
  const step = { tool: 'browser_youtube_play', args: { query: 'Example track' } };
  const success = harness([plan([step])], { found: true, title: 'Example', playback: { verified: true } });
  await success.run('Play Example track');
  assert.equal(success.calls.plans.length, 1);
  assert.match(success.calls.replies[0], /verified/);
  const failed = harness([plan([step]), chat], { found: true, title: 'Example', playback: { verified: false } });
  await failed.run();
  assert.equal(failed.calls.plans.length, 2);
  assert.equal(failed.calls.plans[1].recovery, true);
});

test('a single artifact cannot finish a compound cross-application goal', async () => {
  const h = harness([
    plan([{ tool: 'create_artifact', args: { kind: 'document', title: 'Notes', body: 'Summary' } }]),
    chat,
    plan([{ tool: 'open_app', args: { name: 'Notepad' } }]),
    chat
  ]);
  const checks = [];
  h.context.window.fluffy.verifyTask = async payload => {
    checks.push(payload);
    return checks.length === 1 ? { complete: false, evidence: 'Only a document exists', missing: ['Open Notepad'] }
      : { complete: true, evidence: 'Document created and Notepad opened', missing: [] };
  };
  await h.run('Create a document and open Notepad');
  assert.equal(h.calls.artifacts.length, 1);
  assert.deepEqual(h.calls.apps, ['Notepad']);
  assert.equal(checks.length, 2);
  assert.equal(checks[0].goal, 'Create a document and open Notepad');
});
test('a transient read can recover once and still requires outcome verification', async () => {
  const step = { tool: 'browser_read_page', args: {} };
  const h = harness([plan([step]), plan([step]), chat]);
  h.context.ScoldDecisionPolicy = require('../decision-policy');
  h.context.ScoldRecovery = require('../recovery-policy');
  let reads = 0, checks = 0;
  h.context.window.fluffy.browserAction = async () => {
    if (++reads === 1) throw Error('temporary timeout');
    return { url: 'https://example.org', title: 'Fixture', text: 'Observed content' };
  };
  h.context.window.fluffy.verifyTask = async () => { checks++; return { complete: true, evidence: 'Fixture observed' }; };
  await h.run();
  assert.equal(reads, 2); assert.equal(checks, 1);
  assert.ok(h.calls.plans[1].ledger.some(entry => entry.status === 'failed' && entry.retryable === true));
});
test('a second transient read failure blocks another identical action', async () => {
  const step = { tool: 'browser_read_page', args: {} };
  const h = harness([plan([step]), plan([step]), plan([step])]);
  h.context.ScoldDecisionPolicy = require('../decision-policy');
  h.context.ScoldRecovery = require('../recovery-policy');
  let reads = 0;
  h.context.window.fluffy.browserAction = async () => { reads++; throw Error('temporary timeout'); };
  await h.run();
  assert.equal(reads, 2);
});

test('a requested page heading is returned from the observed page without replanning', async () => {
  const steps = [
    { tool: 'browser_navigate', args: { url: 'http://127.0.0.1/' } },
    { tool: 'browser_read_page', args: {} }
  ];
  const h = harness([plan(steps)], {
    url: 'http://127.0.0.1/', title: 'Fixture', headings: ['Window Browser Check'], text: 'Window Browser Check'
  });
  await vm.runInContext("runAgentTask('Navigate to the page and read the page heading.', [], testAnswer, 'act')", Object.assign(h.context, { testAnswer: element() }));
  assert.equal(h.calls.plans.length, 1);
  assert.match(h.calls.replies[0], /Window Browser Check/);
  assert.ok(h.calls.checkpoints.includes('cleared'));
  const { completedPageHeading } = require('../agent-tools');
  assert.equal(completedPageHeading('Read the second heading', steps, 1, { url: 'http://example.org', headings: ['One'] }), '');
  assert.equal(completedPageHeading('Read the page heading', steps, 1, { url: 'http://example.org', headings: [] }), '');
  assert.equal(completedPageHeading('Read the page heading and compare it', steps, 1, { url: 'http://example.org', headings: ['One'] }), '');
});

test('continued and multi-step tasks retain the verification round', async () => {
  const continued = harness([plan([{ tool: 'create_artifact', args: { kind: 'document', title: 'A', body: 'B' } }], { continue: true }), chat]);
  await continued.run();
  assert.equal(continued.calls.plans.length, 2);
  const multi = harness([plan([
    { tool: 'open_app', args: { name: 'Notepad' } },
    { tool: 'create_artifact', args: { kind: 'document', title: 'A', body: 'B' } }
  ]), chat]);
  await multi.run();
  assert.equal(multi.calls.apps.length, 1);
  assert.equal(multi.calls.artifacts.length, 1);
  assert.equal(multi.calls.plans.length, 2);
});

test('a resumed completed ledger is independently verified even without text observations', async () => {
  const h = harness([chat]);
  const checks = [];
  h.context.window.fluffy.verifyTask = async payload => {
    checks.push(payload);
    return { complete: true, evidence: 'The task result is present.', missing: [] };
  };
  await vm.runInContext("runAgentTask('Finish the task', [], testAnswer, 'ask', null, resumeCheckpoint)",
    Object.assign(h.context, { testAnswer: element(), resumeCheckpoint: {
      taskId: 'resume-ledger', state: 'paused', observations: [], mode: 'ask',
      ledger: [{ tool: 'create_artifact', status: 'completed' }]
    } }));
  assert.equal(checks.length, 1);
  assert.equal(checks[0].taskId, 'resume-ledger');
  assert.equal(checks[0].goal, 'Finish the task');
});

test('a resumed uncertain action is inspected before Scold reports completion', async () => {
  const h = harness([chat]);
  let checks = 0;
  h.context.window.fluffy.verifyTask = async () => { checks++; return { complete: false, evidence: 'The changed state is unknown.', missing: ['result'] }; };
  await vm.runInContext("runAgentTask('Finish the task', [], testAnswer, 'act', null, resumeCheckpoint)",
    Object.assign(h.context, { testAnswer: element(), resumeCheckpoint: {
      taskId: 'resume-uncertain', state: 'paused', observations: [], mode: 'act',
      ledger: [{ tool: 'connector_write', status: 'uncertain' }]
    } }));
  assert.equal(checks, 1);
  assert.ok(h.calls.plans.length >= 1);
});

test('stopping during planning prevents tool execution', async () => {
  const h = harness([]);
  let reject, drained = 0;
  h.context.drainVoiceDirection = () => { drained++; };
  h.context.window.fluffy.planTask = () => new Promise((_resolve, fail) => { reject = fail; });
  h.context.window.fluffy.cancelAgentTask = id => { h.calls.cancelled.push(id); reject(Error('Request cancelled.')); };
  const running = h.run();
  vm.runInContext('stopAgentRun()', h.context);
  await running;
  assert.deepEqual(h.calls.cancelled, ['test-task']);
  assert.equal(h.calls.artifacts.length, 0);
  assert.ok(h.calls.checkpoints.includes('paused'));
  assert.equal(drained, 1);
});

test('stopping during browser inspection never performs the click', async () => {
  const h = harness([plan([{ tool: 'browser_click', args: { text: 'Next' } }])]);
  let release;
  const sent = [];
  h.context.window.fluffy.browserAction = action => {
    sent.push(action.type);
    return new Promise(resolve => { release = resolve; });
  };
  const running = h.run();
  await new Promise(resolve => setImmediate(resolve));
  vm.runInContext('stopAgentRun()', h.context);
  release({ label: 'Next', requiresApproval: false });
  await running;
  assert.deepEqual(sent, ['inspect_click']);
  assert.ok(h.calls.checkpoints.includes('paused'));
});
