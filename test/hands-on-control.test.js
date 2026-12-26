'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const risk = require('../action-risk');
const turns = require('../voice-turns');
const { parseInstantCommand } = require('../local-commands');
const { createInputGuard } = require('../input-guard');
const { readModelStream, completedSteps } = require('../model-stream');
const { connectRealtime } = require('../realtime-connect');
const { assessRisk } = require('../decision-models');
const { checkSetup } = require('../setup-check');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('controls that send, delete or pay are recognised and navigation is not', () => {
  const kind = (label, goal = '', more = {}) => risk.classifyControl({ label, goal, ...more });
  for (const [label, expected] of [['Send', 'send'], ['Send now', 'send'], ['Post', 'send'], ['Submit application', 'send'], ['Place order', 'pay'], ['Pay $14.00', 'pay'],
    ['Buy now', 'pay'], ['Delete Report 01', 'delete'], ['Remove', 'delete'], ['Yes, delete', 'delete'], ['Empty Recycle Bin', 'delete'], ['Envoyer', 'send'], ['Löschen', 'delete'],
    ['بھیجیں', 'send'], ['حذف کریں', 'delete'], ['भुगतान करें', 'pay']]) assert.equal(kind(label), expected, label);
  for (const label of ['Search', 'Next', 'Payment methods', 'Blog post about cats and dogs', 'Recent post', 'Order history', 'Add to cart', 'Remove filters', 'Compose', 'Sign in', 'Facebook', 'Sender'])
    assert.equal(kind(label), null, label);
  assert.equal(kind('Yes', 'Delete my old account'), 'delete');
  assert.equal(kind('Yes', 'Find the weather'), null);
  assert.equal(kind('', 'Send the form', { submit: true }), 'send');
});

test('Enter asks only when it would send, and payments always ask', () => {
  assert.equal(risk.classifyKey({ key: 'Enter', goal: 'Send hi to Sam on WhatsApp', multiline: true }), 'send');
  assert.equal(risk.classifyKey({ key: 'Enter', goal: 'Search for mugs', inForm: true, submitLabel: 'Search' }), null);
  assert.equal(risk.classifyKey({ key: 'Enter', goal: 'Buy a mug', inForm: true, submitLabel: 'Search' }), null);
  assert.equal(risk.classifyKey({ key: 'Enter', inForm: true, submitLabel: 'Pay now' }), 'pay');
  assert.equal(risk.classifyKey({ key: 'Shift+Enter', goal: 'Send a message', multiline: true }), null);
  assert.equal(risk.mustAsk('send', { askIrreversible: false }), false);
  assert.equal(risk.mustAsk('pay', { askIrreversible: false }), true);
  assert.equal(risk.mustAsk('delete'), true);
});

test('an unanswered or malformed risk question is unknown, never safe', async () => {
  const ask = reply => assessRisk({ provider: 'openai' }, 'k', { goal: 'Send it', label: 'Go' }, async () => reply);
  assert.equal(await ask('{"risk":"send"}'), 'send');
  assert.equal(await ask('{"risk":"fine"}'), 'unknown');
  assert.equal(await ask('no idea'), 'unknown');
});

test('instant commands cover plain requests and leave the rest to the planner', () => {
  assert.deepEqual(parseInstantCommand('Open Calculator.'), { type: 'open', name: 'Calculator' });
  assert.equal(parseInstantCommand('hey scold, please scroll down').payload.direction, 'down');
  assert.equal(parseInstantCommand('go to example.com').payload.url, 'https://example.com');
  assert.equal(parseInstantCommand('pause the music').payload.action, 'pause');
  const scroll = parseInstantCommand('scroll down');
  assert.equal(parseInstantCommand('a little more', { previous: scroll }), scroll);
  for (const text of ['open the latest report', 'open Word and write a letter', 'open my email', 'search for mugs', 'delete the file', 'stop', 'again', 'send it', 'scroll down and click buy'])
    assert.equal(parseInstantCommand(text), null, text);
});

test('voice turns wait for unfinished speech and ignore filler', () => {
  assert.ok(turns.turnDelay('send an email to') > 1500);
  assert.ok(turns.turnDelay('Open the calendar for tomorrow.') < 500);
  assert.equal(turns.isFiller('um okay'), true);
  assert.equal(turns.isFiller('okay open Word'), false);
  assert.equal(turns.approvalAnswer('Yes, go ahead.'), 'yes');
  assert.equal(turns.approvalAnswer('No.'), 'no');
  assert.equal(turns.approvalAnswer('yes but change the subject'), null);
});

test('talking over Scold is noticed once, and its own echo is not', () => {
  const run = levels => { const d = turns.createBargeInDetector(); let at = 0, hits = 0; for (let i = 0; i < 40; i++) d.feed(0.003, false, at += 50); for (const v of levels) if (d.feed(v, true, at += 50)) hits++; return hits; };
  const echo = Array.from({ length: 80 }, (_, i) => i % 3 ? 0.05 : 0.03);
  assert.equal(run(echo), 0);
  assert.equal(run([...echo, 0.2, 0.01, 0.2, 0.01]), 0);
  assert.equal(run([...echo, ...Array(20).fill(0.16)]), 1);
});

test('the input guard stops on Escape twice and pauses only while watching', () => {
  const child = Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stdin: new EventEmitter(), kill() { this.killed = true; } });
  let stops = 0, takeovers = 0, clock = 0, starts = 0;
  const guard = createInputGuard({ spawnHelper: () => { starts++; return child; }, onStop: () => stops++, now: () => clock });
  guard.hold('task');
  child.stdout.emit('data', 'ready\nuser\nesc'); child.stdout.emit('data', 'ape-twice\n');
  assert.deepEqual([stops, takeovers, starts], [1, 0, 1]);
  const release = guard.watchTakeover(() => takeovers++);
  child.stdout.emit('data', 'user\n'); assert.equal(takeovers, 0); // Leftover movement from pressing Run.
  clock = 400; child.stdout.emit('data', 'user\nuser\n'); assert.equal(takeovers, 1);
  release(); guard.stop(); assert.equal(child.killed, true);
});

test('Anthropic and Gemini replies stream with their usage', async () => {
  const run = async events => {
    const seen = [], usage = [];
    const text = await readModelStream(new Response(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('')).body, (_d, all) => seen.push(all), u => usage.push(u));
    return { text, seen, usage };
  };
  const claude = await run([{ type: 'message_start', message: { usage: { input_tokens: 9, output_tokens: 1 } } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hel' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: 'lo' } }, { type: 'message_delta', usage: { output_tokens: 4 } }]);
  assert.deepEqual([claude.text, claude.seen, claude.usage], ['Hello', ['Hel', 'Hello'], [{ usage: { input_tokens: 9 } }, { usage: { output_tokens: 4 } }]]);
  const part = (text, total) => ({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { candidatesTokenCount: total } });
  const gemini = await run([part('A', 1), part('B', 2)]);
  assert.deepEqual([gemini.text, gemini.usage], ['AB', [{ usageMetadata: { candidatesTokenCount: 2 } }]]);
  assert.deepEqual(completedSteps('{"steps":[{"tool":"a","args":{"t":"}]\\""}},{"tool":"b","ar'), [{ tool: 'a', args: { t: '}]"' } }]);
});

function element() {
  return { children: [], dataset: {}, textContent: '', classList: { add() {}, remove() {} }, append(...n) { this.children.push(...n); }, replaceChildren(...n) { this.children = n; }, remove() {} };
}
function taskHarness({ plans, browserAction, onPlan = () => {}, preferences = {} }) {
  let progress; const log = [], buttons = [], payloads = [];
  const context = vm.createContext({
    ScoldTaskStateMachine: require('../task-state-machine'), ScoldEvidence: require('../outcome-evidence'), ScoldDecisionPolicy: require('../decision-policy'),
    ScoldRecovery: require('../recovery-policy'), ScoldActionRisk: risk, setTimeout, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { createElement: tag => { const node = element(); if (tag === 'button') buttons.push(node); return node; }, createTextNode: text => ({ textContent: text }) },
    window: { crypto: { randomUUID: () => 't' }, fluffy: { onAgentProgress: fn => { progress = fn; }, cancelAgentTask() {}, agentState: async () => ({ preferences }),
      planTask: async payload => { payloads.push(JSON.parse(JSON.stringify(payload))); await onPlan(progress, payloads.length, log); return { output: JSON.stringify(plans[payloads.length - 1]), provider: 'test' }; },
      verifyTask: async () => ({ complete: true, evidence: 'ok', missing: [] }),
      browserAction: async action => { log.push(action.type); return browserAction(action); } } },
    $: () => ({ value: 'tools' }), activeSpaceId: 'personal', isLocalOfficeCommand: () => false, getActiveSpaceContext: () => '', setAgentMood() {}, persistAgentThread() {}, speakAgentReply() {}
  });
  vm.runInContext(read('agent-tools.js'), context);
  context.answer = element();
  return { log, buttons, payloads, context, start: goal => { context.goal = goal; return vm.runInContext("runAgentTask(goal, [], answer, 'act')", context); } };
}
const plan = (steps, more = {}) => ({ route: 'tools', reply: 'Working.', steps, continue: true, ...more });
const done = { route: 'chat', reply: 'Finished', steps: [], continue: false };
const until = async check => { for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(check(), 'timed out'); };

test('Act and report waits for a person before sending, and declining sends nothing', async () => {
  for (const approve of [true, false]) {
    const h = taskHarness({ plans: [plan([{ tool: 'browser_click', args: { text: 'Send' } }]), done],
      browserAction: action => action.type === 'inspect_click' ? { label: 'Send', submit: true, requiresApproval: true } : { clicked: 'Send', changed: true } });
    const run = h.start('Send the message');
    await until(() => h.buttons.some(b => b.textContent === 'Approve: Send'));
    assert.deepEqual(h.log, ['inspect_click']);
    // The same question can be answered by voice.
    vm.runInContext('activeAgentRun.voiceApproval.answer(' + approve + ')', h.context);
    await run;
    assert.deepEqual(h.log, approve ? ['inspect_click', 'click'] : ['inspect_click']);
  }
  const off = taskHarness({ preferences: { askIrreversible: false }, plans: [plan([{ tool: 'browser_click', args: { text: 'Send' } }]), done],
    browserAction: action => action.type === 'inspect_click' ? { label: 'Send', submit: true, requiresApproval: true } : { clicked: 'Send', changed: true } });
  await off.start('Send the message');
  assert.deepEqual(off.log, ['inspect_click', 'click']);
});

test('a reading step starts while the plan is being written and runs once', async () => {
  const step = { tool: 'browser_navigate', args: { url: 'https://example.com' } };
  let startedEarly = false;
  const h = taskHarness({ plans: [plan([step]), done], browserAction: () => ({ title: 'Example', url: 'https://example.com', text: 'Hi' }),
    onPlan: async (progress, count, log) => { if (count === 1) { progress({ taskId: 't', kind: 'step_ready', index: 0, step }); await new Promise(r => setTimeout(r, 10)); startedEarly = log.length === 1; } } });
  await h.start('Read example.com');
  assert.equal(startedEarly, true);
  assert.deepEqual(h.log, ['navigate']);
  assert.match(h.payloads[1].observations.join(' '), /Example/);
});

test('a revised plan discards early results and tells the planner', async () => {
  const early = { tool: 'browser_navigate', args: { url: 'https://a.example' } }, final = { tool: 'browser_navigate', args: { url: 'https://b.example' } };
  const h = taskHarness({ plans: [plan([final]), done], browserAction: action => ({ title: action.url, url: action.url }),
    onPlan: async (progress, count) => { if (count === 1) progress({ taskId: 't', kind: 'step_ready', index: 0, step: early }); } });
  await h.start('Read b.example');
  assert.deepEqual(h.log, ['navigate', 'navigate']);
  assert.match(h.payloads[1].observations[0], /already ran while the plan was being revised/);
});

test('live voice keeps the key in the main process and tries the next model', async () => {
  const calls = [];
  const fetcher = async (url, options) => { calls.push({ url, auth: options.headers.Authorization, session: JSON.parse(options.body.get('session')) });
    return calls.length === 1 ? new Response('{"error":{"code":"model_not_found"}}', { status: 404 }) : new Response('v=0 answer', { status: 201 }); };
  const result = await connectRealtime({ sdp: 'v=0 offer', key: 'secret', fetcher, models: ['a', 'b'] });
  assert.deepEqual(result, { sdp: 'v=0 answer', model: 'b' });
  assert.equal(calls[1].session.audio.input.turn_detection.interrupt_response, true);
  await assert.rejects(connectRealtime({ sdp: 'v=0', key: '' }), /needs an OpenAI API key/);
});

test('live voice does not run tool calls from an answer the user interrupted', () => {
  const sent = [], tasks = [];
  const context = vm.createContext({ document: { querySelector: () => null }, activeAgentRun: null, activeScreenTask: null, isSubmittingTask: false, setTimeout, console,
    routeVoiceDirection: () => false, sendTask: async text => { tasks.push(text); }, $$: () => [], messageText: () => '', toast() {} });
  vm.runInContext(read('realtime-voice.js') + "\nrealtimeVoice = { channel: { readyState: 'open', send: value => sent.push(JSON.parse(value)) } }; globalThis.feed = event => receiveRealtimeEvent(realtimeVoice, event);", Object.assign(context, { sent }));
  const output = [{ type: 'function_call', name: 'run_task', call_id: 'c', arguments: '{"request":"Open Word"}' }];
  context.feed({ type: 'response.done', response: { status: 'cancelled', output } });
  assert.deepEqual(tasks, []);
  context.feed({ type: 'response.done', response: { status: 'completed', output } });
  assert.deepEqual(tasks, ['Open Word']);
  assert.deepEqual(sent.map(item => item.type), ['conversation.item.create', 'response.create']);
});

test('the setup check explains a missing key and never returns one', async () => {
  const result = await checkSetup({ platform: 'win32', settings: { provider: 'openai' }, hasKey: async () => false, findBrowser: async () => 'x', speechLanguages: async () => ['en-US'],
    helperPaths: ['C:\\S\\FluffyGuard.exe'], exists: async () => { throw Error('missing'); } });
  assert.equal(result.ready, false);
  assert.match(result.checks.find(c => c.id === 'model').detail, /No API key/);
  assert.match(result.checks.find(c => c.id === 'desktop').detail, /FluffyGuard\.exe/);
});

test('the demo finishes with a valid scripted plan and never calls a model', () => {
  const source = read('onboarding.js'), prompt = source.match(/const prompt = '([^']+)'/)[1];
  const plan = vm.runInNewContext('(' + source.match(/const plan = (\{[\s\S]*?\}\] \});/)[1] + ')');
  require('../plan-validation').validatePlan(JSON.stringify(plan));
  assert.ok(plan.steps[0].args.rows.length > 5);
  assert.equal(plan.continue, false);
  assert.equal(require('../outcome-evidence').canFinishDirect(prompt, 'create_artifact'), true);
});
