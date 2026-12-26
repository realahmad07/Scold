'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const policy = require('../decision-policy');
const { validatePlan } = require('../plan-validation');
const { compactPageObservation } = require('../page-observation');

function loadWithElectron(file, electron) {
  const full = path.join(root, file), mod = new Module(full, module);
  mod.filename = full; mod.paths = Module._nodeModulePaths(root);
  const original = mod.require.bind(mod);
  mod.require = name => name === 'electron' ? electron : original(name);
  mod._compile(read(file), full);
  return mod.exports;
}
function element() {
  return { children: [], dataset: {}, textContent: '', classList: { add() {}, remove() {} },
    append(...nodes) { this.children.push(...nodes); }, replaceChildren(...nodes) { this.children = nodes; }, remove() {} };
}
// Runs the real task loop with scripted plans and browser results.
async function runTask(plans, browserAction, verifyTask) {
  const calls = { plans: [], browser: [], metrics: [], mcp: [] };
  const context = vm.createContext({
    ScoldTaskStateMachine: require('../task-state-machine'), ScoldEvidence: require('../outcome-evidence'),
    ScoldDecisionPolicy: policy, ScoldRecovery: require('../recovery-policy'), setTimeout,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { createElement: element, createTextNode: text => ({ textContent: text }) },
    window: { crypto: { randomUUID: () => 'test-task' }, fluffy: {
      planTask: async payload => {
        calls.plans.push(JSON.parse(JSON.stringify(payload)));
        const plan = typeof plans === 'function' ? plans(calls.plans.length) : plans[calls.plans.length - 1];
        if (!plan) throw Error('Unexpected extra model call');
        return { output: JSON.stringify(plan), provider: 'test' };
      },
      verifyTask, cancelAgentTask() {},
      agentState: async (action, collection, value) => { if (collection === 'taskMetrics') calls.metrics.push(value); },
      updateMcpTask: async update => { calls.mcp.push(update); },
      browserAction: async action => { calls.browser.push(action); return browserAction(action); }
    } },
    $: () => ({ value: 'tools' }), activeSpaceId: 'personal', isLocalOfficeCommand: () => false,
    getActiveSpaceContext: () => '', setAgentMood() {}, persistAgentThread() {}, speakAgentReply() {}
  });
  vm.runInContext(read('agent-tools.js'), context);
  context.answer = element();
  await vm.runInContext("runAgentTask('Do the web task', [], answer, 'act', null, null, null, {taskId:'mcp'})", context);
  return calls;
}
const plan = (tool, args, more = {}) => ({ route: 'tools', reply: 'I did it.', steps: [{ tool, args }], continue: true, ...more });
const done = { route: 'chat', reply: 'Finished', steps: [], continue: false };

test('an unverified outcome is never reported as completed', async () => {
  const calls = await runTask(() => done, async () => ({}), async () => ({ complete: false, evidence: 'No receipt', missing: ['Receipt'] }))
    .catch(error => error);
  assert.equal(calls.metrics[0].status, 'completed', 'a plain chat reply has nothing to verify');

  const blocked = await runTask(count => count % 2 ? plan('browser_click', { text: 'Go' + count }) : done,
    async action => action.type === 'inspect_click' ? { label: action.text } : { changed: true, url: 'https://a.test', page: {} },
    async () => ({ complete: false, evidence: 'No receipt', missing: ['Receipt'] }));
  assert.equal(blocked.metrics[0].status, 'paused');
  assert.equal(blocked.mcp.at(-1).status, 'paused');
  assert.match(blocked.mcp.at(-1).result, /do not establish completion.*No receipt/);
});

test('a repeated action after verification stops as paused with an honest result', async () => {
  const same = plan('browser_type', { text: 'x' }, { continue: false });
  const calls = await runTask(() => same, async () => ({ typedCharacters: 1 }));
  assert.equal(calls.metrics[0].status, 'paused');
  assert.match(calls.mcp.at(-1).result, /could not be verified/);
});

test('a rejected request leaves the ledger clear so the corrected step can run', async () => {
  let focused = false;
  const calls = await runTask([plan('browser_type', { text: 'cats' }), plan('browser_click', { text: 'Search' }), plan('browser_type', { text: 'cats' }), done],
    async action => {
      if (action.type === 'type' && !focused) throw Error('No matching text field. No action was run.');
      if (action.type === 'click') focused = true;
      return { label: 'Search', changed: true, typedCharacters: 4, page: {} };
    }, async () => ({ complete: true, evidence: 'Typed', missing: [] }));
  assert.equal(calls.plans[1].ledger.length, 0);
  assert.match(calls.plans[1].observations[0], /Nothing was changed/);
  assert.equal(policy.assessPlan(plan('browser_type', { text: 'cats' }), calls.plans[2].ledger).accepted, true);
  assert.equal(calls.metrics[0].status, 'completed');
});

test('separate recovered failures do not end a long task, continuous failure does', async () => {
  let count = 0;
  const long = await runTask(round => round <= 8 ? plan('browser_navigate', { url: 'https://a.test/' + round }) : done,
    async () => { if (++count % 2) throw Error('The browser timed out.'); return { url: 'https://a.test', text: 'ok' }; },
    async () => ({ complete: true, evidence: 'Read', missing: [] }));
  assert.equal(long.metrics[0].status, 'completed');
  const stuck = await runTask(round => plan('browser_navigate', { url: 'https://a.test/' + round }), async () => { throw Error('The browser timed out.'); });
  assert.equal(stuck.plans.length, 3);
  assert.equal(stuck.metrics[0].status, 'paused');
  assert.match(stuck.mcp.at(-1).result, /could not verify.*timed out/);
});

test('reaching the round limit is paused, not failed', async () => {
  const calls = await runTask(round => plan('browser_navigate', { url: 'https://a.test/' + round }), async () => ({ url: 'https://a.test', text: 'ok' }));
  assert.equal(calls.plans.length, 24);
  assert.equal(calls.metrics[0].status, 'paused');
  assert.match(calls.mcp.at(-1).result, /24-round/);
});

test('only harmless actions that changed the page may repeat', () => {
  const next = { tool: 'browser_click', args: { text: 'Next' } };
  const ledger = policy.cleanLedger([policy.ledgerEntry(next, 'completed', false, true)]);
  assert.equal(policy.assessPlan({ steps: [next] }, ledger).accepted, true);
  assert.equal(policy.assessPlan({ steps: [next] }, [policy.ledgerEntry(next, 'completed')]).accepted, false);
  assert.equal(policy.assessPlan({ steps: [next] }, [policy.ledgerEntry(next, 'uncertain', false, true)]).accepted, false);
  const write = { tool: 'write_folder_file', args: { name: 'a.txt', content: 'x' } };
  assert.equal(policy.assessPlan({ steps: [write] }, policy.cleanLedger([{ ...policy.ledgerEntry(write, 'completed'), repeatable: true }])).accepted, false);
  const key = value => ({ tool: 'browser_press_key', args: { key: value } });
  assert.equal(policy.assessPlan({ steps: [key('Tab'), key('Tab')] }).accepted, true);
  assert.equal(policy.assessPlan({ steps: [key('Enter'), key('Enter')] }).accepted, false);
});

test('a sensitive click is never marked repeatable', async () => {
  const calls = await runTask([plan('browser_click', { text: 'Buy now' }), done],
    async action => action.type === 'inspect_click' ? { label: 'Buy now', requiresApproval: true } : { changed: true, page: {} },
    async () => ({ complete: true, evidence: 'ok', missing: [] }));
  assert.equal(policy.assessPlan(plan('browser_click', { text: 'Buy now' }), calls.plans[1].ledger).accepted, false);
});

test('every tool the planner advertises for meetings, tabs and scrolling validates', () => {
  const check = (tool, args) => validatePlan(JSON.stringify({ route: 'tools', reply: 'ok', steps: [{ tool, args }] }));
  check('open_meeting', {}); check('open_meeting', { provider: 'zoom' });
  check('browser_scroll', { direction: 'down' }); check('browser_tabs', { action: 'switch', targetId: 'x' });
  check('browser_type', { text: 'a', label: 'Name' });
  assert.throws(() => check('open_meeting', { provider: 'other' }), /open_meeting accepts/);
  assert.throws(() => check('browser_tabs', { action: 'switch' }), /observed targetId/);
});

test('non-Groq providers get one plan repair before the task fails', async () => {
  for (const provider of ['openai', 'anthropic', 'gemini']) {
    const handlers = new Map(), original = global.fetch, bodies = [];
    loadWithElectron('planner.js', { ipcMain: { on: (k, v) => handlers.set(k, v), handle: (k, v) => handlers.set(k, v) } })
      .registerPlanner({ readSettings: () => ({ provider, roleModels: { [provider]: { fast: require('../model-client').presets[provider].model } } }), modelKey: async () => 'test-key' });
    const outputs = ['Sure! I will do that.', '{"route":"chat","reply":"Repaired","steps":[],"continue":false}'];
    global.fetch = async (_url, options) => {
      bodies.push(options.body);
      const text = outputs[Math.min(bodies.length, 2) - 1];
      const data = provider === 'openai' ? { output_text: text } : provider === 'anthropic' ? { content: [{ type: 'text', text }] }
        : { candidates: [{ content: { parts: [{ text }] } }] };
      return { ok: true, json: async () => data };
    };
    try {
      const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1, send() {} } }, { prompt: 'Explain tides', taskId: 't-' + provider });
      assert.equal(JSON.parse(result.output).reply, 'Repaired');
      assert.equal(bodies.length, 2);
      assert.match(bodies[1], /Validation feedback/);
    } finally { global.fetch = original; }
  }
});

test('a compatible server that ignores streaming still returns its answer', async () => {
  const { requestModel } = require('../model-client');
  const original = global.fetch, bodies = [];
  global.fetch = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ready' } }] }), { headers: { 'content-type': 'application/json' } });
  };
  try {
    assert.equal(await requestModel({ provider: 'local', model: 'm' }, '', 'Answer.', [{ role: 'user', content: 'Hi' }], null, null, { onDelta() {} }), 'ready');
    assert.deepEqual(bodies.map(body => body.stream), [true, undefined]);
  } finally { global.fetch = original; }
});

test('shortened page observations keep part of every section and stay valid JSON', () => {
  const page = { title: 'T', url: 'https://a.test', headings: ['H'], fields: [{ label: 'Email', type: 'text' }], buttons: Array(40).fill('A button name'),
    text: 'word "quoted" '.repeat(700), links: Array.from({ length: 35 }, (_, i) => ({ text: 'Link ' + i, url: 'https://a.test/' + i })) };
  for (const limit of [2500, 4000, 12000]) for (const value of [page, { clicked: 'Go', page }]) {
    const short = compactPageObservation('Read: ' + JSON.stringify(value) + '\nObserved evidence: page', limit);
    assert.ok(short.length <= limit);
    const parsed = JSON.parse(short.slice(6, short.lastIndexOf('\nObserved evidence')));
    const kept = parsed.page || parsed;
    assert.ok(kept.fields.length && kept.buttons.length && kept.links.length && kept.text.length > limit * .3, 'limit ' + limit);
  }
  assert.equal(compactPageObservation('plain '.repeat(900), 2500), null);
});

test('the desktop loop compares frames with frames and actions with actions', async () => {
  const nodes = [], executed = [], analyses = [];
  const makeNode = tag => { const node = { tag, children: [], style: {}, dataset: {}, append(...c) { this.children.push(...c); }, replaceChildren() {}, setAttribute() {}, before() {}, click() { return this.onclick?.(); } }; nodes.push(node); return node; };
  const task = { answer: makeNode('div'), body: {}, sessionSteps: 0, sourceId: 'window:3', text: 'Open settings', mode: 'act', progress: [], pendingDirections: [] };
  const frame = Array(256 * 160).fill(10); let paused = '', captures = 0;
  const context = vm.createContext({ console, performance, setTimeout, activeSpaceId: 'personal', task,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, $: () => null,
    document: { createElement: makeNode, createTextNode: text => ({ text }) },
    DesktopActions: require('../desktop-actions'), DesktopSafety: require('../desktop-safety'),
    ScoldFrames: { previewSignature: async () => frame.slice(), frameDifference: require('../frame-observer').frameDifference },
    parseLocalScreenCommand: () => null, setAgentMood() {}, persistAgentThread() {},
    window: { fluffy: { captureDesktopWindow: async () => ({ captureId: 'c', image: 'image-' + ++captures, name: 'App', provider: 'test', sourceId: 'window:3', width: 640, height: 480, elements: [], timings: {} }),
      analyzeDesktopWindow: async payload => { analyses.push(payload); return { output: JSON.stringify({ status: 'continue', summary: 'Open it', actions: [{ type: 'click', x: 20, y: 20 }] }), sourceId: 'window:3', width: 640, height: 480, timings: {} }; },
      discardDesktopPreview() {}, showAgentWindow() {}, agentState: async () => {} } } });
  vm.runInContext(read('screen-agent.js'), context);
  const finished = new Promise(resolve => { context.pauseForManualControl = (_task, reason) => { paused = reason; resolve(); }; });
  context.executeInterruptibleScreenActions = async (_task, _capture, actions) => { executed.push(actions); return actions.length; };
  vm.runInContext('activeScreenTask = task; void previewScreenRound(task)', context);
  await finished;
  assert.match(paused, /did not change after repeated attempts/);
  assert.equal(executed.length, 1, 'the same click must not be sent again to an unchanged window');
  assert.ok(analyses[1].recovery && analyses[1].progress.some(item => /no visible screen change/.test(item)));
});

test('damaged agent state is set aside and unreadable state is preserved', () => {
  const { AgentState } = loadWithElectron('agent-state.js', { ipcMain: { handle() {} } });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-state-'));
  try {
    for (const [index, content] of ['{"memory":[{"te', '\0\0\0\0', 'null', ''].entries()) {
      const file = path.join(folder, index + '.json'); fs.writeFileSync(file, content);
      const state = new AgentState(file);
      assert.deepEqual(state.data.memory, []);
      assert.equal(fs.readFileSync(state.damagedCopy, 'utf8'), content);
      state.save();
      assert.equal(new AgentState(file).damagedCopy, '');
    }
    const mixed = path.join(folder, 'mixed.json'); fs.writeFileSync(mixed, '{"memory":"bad","skills":[{"id":"a","name":"Keep"}],"custom":1}');
    const state = new AgentState(mixed);
    assert.deepEqual([state.data.memory, state.data.skills[0].name, state.data.custom], [[], 'Keep', 1]);
    fs.mkdirSync(path.join(folder, 'locked.json'));
    assert.throws(() => new AgentState(path.join(folder, 'locked.json')), /existing file was preserved/);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('failed calls show their reason without the internal channel name', async () => {
  let api;
  const context = vm.createContext({ require: () => ({ contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
    ipcRenderer: { invoke: async () => { throw new Error("Error invoking remote method 'fluffy:agent:plan': Error: Add an API key."); }, on() {}, send() {} } }) });
  vm.runInContext(read('preload.js'), context);
  await assert.rejects(api.planTask({}), error => error.message === 'Add an API key.');
});
