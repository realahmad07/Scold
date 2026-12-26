'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'screen-agent.js'), 'utf8');
const helper = source.match(/async function executeInterruptibleScreenActions\([\s\S]*?\n\}/)[0];
const roundHelpers = source.match(/function invalidateScreenRound\([\s\S]*?\n\}/)[0] + '\n' +
  source.match(/function isCurrentScreenRound\([\s\S]*?\n\}/)[0];
const previewRound = source.match(/async function previewScreenRound\(task\) \{[\s\S]*?^\}/m)[0];
const steeringControls = source.match(/function addScreenSteeringControls\(answer, task\) \{[\s\S]*?^\}/m)[0];

function setup(execute) {
  const checkpoints = [];
  let progressListener = null;
  const context = vm.createContext({
    window: { fluffy: {
      executeDesktopActions: execute,
      onDesktopActionProgress(callback) { progressListener = callback; return () => { progressListener = null; }; },
      cancelDesktopExecution(id) { context.cancelled = id; }
    } },
    describeScreenAction: action => action.type,
    saveScreenTaskCheckpoint: (_task, state) => checkpoints.push(state)
  });
  vm.runInContext(helper, context);
  return { context, checkpoints, progress: value => progressListener?.(value), run: () => vm.runInContext('executeInterruptibleScreenActions(task, {}, actions)', context) };
}
const actions = [{ type: 'click' }, { type: 'type' }, { type: 'key' }];

test('batched screen actions checkpoint progress and cancel remaining inputs on stop or redirect', async () => {
  for (const interrupt of ['stop', 'redirect']) {
    const sent = [];
    let h;
    h = setup(async payload => {
      sent.push(payload.actions.map(action => action.type));
      assert.equal(payload.reportActionProgress, true);
      h.progress({ executionId: payload.executionId, completed: 1 });
      if (interrupt === 'stop') h.context.task.stopped = true;
      else h.context.task.pendingDirections.push('Use another tab');
      h.context.window.fluffy.cancelDesktopExecution(payload.executionId);
      throw Error('Desktop input cancelled.');
    });
    h.context.task = { stopped: false, pendingDirections: [], progress: [], sessionSteps: 0 };
    h.context.actions = actions;
    await assert.rejects(h.run(), /cancelled/);
    assert.deepEqual(sent, [['click', 'type', 'key']]);
    assert.equal(h.context.task.sessionSteps, 1);
    assert.equal(h.context.task.currentAction, 'type');
    assert.deepEqual(h.checkpoints, ['executing', 'executing']);
    assert.ok(h.context.cancelled);
  }
});

test('a desktop redirect cancels the loading-change wait immediately', () => {
  let cancelledWait = '';
  const makeNode = kind => ({ kind, children: [], value: '', append(...items) { this.children.push(...items); },
    before() {}, focus() {}, setAttribute() {} });
  const answer = makeNode('answer');
  const task = { pendingDirections: [], waitId: 'loading-wait', progress: [], shareSession: false };
  const context = vm.createContext({
    task, answer,
    window: { fluffy: { cancelDesktopWait: id => { cancelledWait = id; } } },
    document: { createElement: makeNode },
    cancelScreenExecution() {}, saveScreenTaskCheckpoint() {}
  });
  vm.runInContext(steeringControls, context);
  vm.runInContext('addScreenSteeringControls(answer, task)', context);
  const form = answer.children.find(node => node.kind === 'form');
  form.children[0].value = 'Use the other window';
  form.onsubmit({ preventDefault() {} });
  assert.equal(cancelledWait, 'loading-wait');
  assert.deepEqual(task.pendingDirections, ['Use the other window']);
});

test('failed input preserves the uncertain action for recovery', async () => {
  const h = setup(async () => { throw Error('Input failed'); });
  h.context.task = { stopped: false, pendingDirections: [], progress: [], sessionSteps: 0 };
  h.context.actions = actions;
  await assert.rejects(h.run(), /Input failed/);
  assert.equal(h.context.task.currentAction, 'click');
  assert.equal(h.context.task.sessionSteps, 0);
  assert.deepEqual(h.checkpoints, ['executing']);
});

test('a stop can cancel in-flight input and leaves an uncertain checkpoint', async () => {
  let rejectInput, cancelled;
  const h = setup(() => new Promise((_, reject) => { rejectInput = reject; }));
  h.context.task = { stopped: false, pendingDirections: [], progress: [], sessionSteps: 0 };
  h.context.actions = actions;
  h.context.window.fluffy.cancelDesktopExecution = id => { cancelled = id; rejectInput(Error('Desktop input cancelled')); };
  const cancel = source.match(/function cancelScreenExecution\([\s\S]*?\n\}/)[0];
  vm.runInContext(cancel, h.context);
  const running = h.run();
  h.context.task.stopped = true;
  vm.runInContext('cancelScreenExecution(task)', h.context);
  await assert.rejects(running, /cancelled/);
  assert.ok(cancelled);
  assert.equal(h.context.task.currentAction, 'click');
  assert.equal(h.context.task.sessionSteps, 0);
});

test('status verification does not trigger a sensitive-action pause', () => {
  const review = source.match(/function requiresHumanReview\([\s\S]*?\n\}/)[0];
  const context = vm.createContext({});
  vm.runInContext(review, context);
  assert.equal(vm.runInContext("requiresHumanReview({ summary: 'Click Run sample and confirm the status changes' })", context), false);
  assert.equal(vm.runInContext("requiresHumanReview({ summary: 'Confirm the purchase' })", context), true);
  assert.equal(vm.runInContext("requiresHumanReview({ summary: 'Send the message' })", context), true);
});

test('a capture that returns after task pause is discarded without rendering stale controls', async () => {
  let resolveCapture;
  const discarded = [];
  const task = { paused: false, stopped: false, sessionSteps: 0, fullDesktop: false, sourceId: 'window:1' };
  const context = vm.createContext({
    activeScreenTask: task, task,
    window: { fluffy: {
      captureDesktopWindow: () => new Promise(resolve => { resolveCapture = resolve; }),
      discardDesktopPreview: id => discarded.push(id)
    } },
    saveScreenTaskCheckpoint() {}, setAgentMood() {}
  });
  vm.runInContext(roundHelpers + '\n' + previewRound, context);
  const running = context.previewScreenRound(task);
  vm.runInContext('invalidateScreenRound(task)', context);
  resolveCapture({ captureId: 'stale-preview', image: 'fixture', timings: {} });
  await running;
  assert.deepEqual(discarded, ['stale-preview']);
  assert.equal(task.captureId, undefined);
});

test('a screenshot decode that finishes after pause cannot start stale screen UI work', async () => {
  let resolveSignature, startedSignature;
  const signatureStarted = new Promise(resolve => { startedSignature = resolve; });
  const discarded = [];
  const task = { paused: false, stopped: false, sessionSteps: 0, fullDesktop: false, sourceId: 'window:2', progress: [] };
  const context = vm.createContext({
    activeScreenTask: task, task,
    window: { fluffy: {
      captureDesktopWindow: async () => ({ captureId: 'decoded-preview', image: 'fixture', timings: {} }),
      discardDesktopPreview: id => discarded.push(id)
    } },
    ScoldFrames: { previewSignature: () => { startedSignature(); return new Promise(resolve => { resolveSignature = resolve; }); } },
    saveScreenTaskCheckpoint() {}, setAgentMood() {}
  });
  vm.runInContext(roundHelpers + '\n' + previewRound, context);
  const running = context.previewScreenRound(task);
  await signatureStarted;
  vm.runInContext('invalidateScreenRound(task)', context);
  resolveSignature(null);
  await running;
  assert.deepEqual(discarded, ['decoded-preview']);
  assert.equal(task.captureId, null);
});

test('an analysis reply that arrives after pause cannot render or execute its old plan', async () => {
  let resolveAnalysis, signalAnalysis;
  const analysisStarted = new Promise(resolve => { signalAnalysis = resolve; });
  const discarded = [], actionsRun = [], nodes = [];
  const makeNode = tag => {
    const node = { tag, children: [], style: {}, append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; }, setAttribute() {}, before() {} };
    nodes.push(node);
    return node;
  };
  const answer = makeNode('div'), body = { scrollTop: 0, scrollHeight: 0 };
  const task = { answer, body, paused: false, stopped: false, sessionSteps: 0, fullDesktop: false,
    sourceId: 'window:3', text: 'Send the message', mode: 'ask', progress: [], pendingDirections: [],
    shareSession: false, backgroundControl: false, strictBackground: false };
  const context = vm.createContext({
    activeScreenTask: task, activeSpaceId: 'personal', lastLocalScreenAction: null, task,
    window: { fluffy: {
      captureDesktopWindow: async () => ({ captureId: 'analysis-preview', image: 'fixture', provider: 'fixture', name: 'Mail', sourceId: 'window:3', width: 640, height: 480, elements: [], timings: {} }),
      analyzeDesktopWindow: () => { signalAnalysis(); return new Promise(resolve => { resolveAnalysis = resolve; }); },
      discardDesktopPreview: id => discarded.push(id),
      executeDesktopActions: async payload => actionsRun.push(payload.actions)
    } },
    document: { createElement: makeNode, createTextNode: text => ({ text }) },
    ScoldFrames: { previewSignature: async () => null, frameDifference: () => null },
    parseLocalScreenCommand: () => null,
    saveScreenTaskCheckpoint() {}, setAgentMood() {}, persistAgentThread() {},
    pauseForManualControl(_task, reason) { throw Error('Unexpected pause: ' + reason); }
  });
  vm.runInContext(roundHelpers + '\n' + steeringControls + '\n' + previewRound, context);
  await context.previewScreenRound(task);
  const share = nodes.find(node => node.textContent === 'Share preview and continue');
  assert.ok(share?.onclick);
  const sharing = share.onclick();
  await analysisStarted;
  vm.runInContext('invalidateScreenRound(task)', context);
  resolveAnalysis({ output: JSON.stringify({ status: 'continue', summary: 'Send the message', actions: [{ type: 'click', x: 20, y: 20 }] }), timings: {} });
  await sharing;
  assert.deepEqual(discarded, ['analysis-preview']);
  assert.deepEqual(actionsRun, []);
});

test('manual takeover uses the exposed window handoff and keeps errors visible', () => {
  const pause = source.match(/function pauseForManualControl\([\s\S]*?\n\}/)[0];
  let hidden = 0;
  const element = () => ({ replaceChildren() {}, append() {} });
  const task = { answer: element(), spaceId: 'personal', roundSequence: 0 };
  const context = vm.createContext({
    activeScreenTask: task, document: { createElement: element }, cancelScreenExecution() {},
    window: { fluffy: { hideAgentForTakeover() { hidden++; } } },
    saveScreenTaskCheckpoint() {}, setAgentMood() {}, persistAgentThread() {}
  });
  vm.runInContext(roundHelpers + '\n' + pause, context);
  context.task = task;
  vm.runInContext("pauseForManualControl(task, 'Analysis paused')", context);
  assert.equal(task.paused, true);
  assert.equal(hidden, 0);
  vm.runInContext("pauseForManualControl(task, 'Take control', true)", context);
  assert.equal(hidden, 1);
  assert.equal(task.roundSequence, 2);
});
