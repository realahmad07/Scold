'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'screen-agent.js'), 'utf8');
const helper = source.match(/async function executeInterruptibleScreenActions\([\s\S]*?\n\}/)[0];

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

test('manual takeover uses the exposed window handoff and keeps errors visible', () => {
  const pause = source.match(/function pauseForManualControl\([\s\S]*?\n\}/)[0];
  let hidden = 0;
  const element = () => ({ replaceChildren() {}, append() {} });
  const task = { answer: element(), spaceId: 'personal' };
  const context = vm.createContext({
    activeScreenTask: task, document: { createElement: element }, cancelScreenExecution() {},
    window: { fluffy: { hideAgentForTakeover() { hidden++; } } },
    saveScreenTaskCheckpoint() {}, setAgentMood() {}, persistAgentThread() {}
  });
  vm.runInContext(pause, context);
  context.task = task;
  vm.runInContext("pauseForManualControl(task, 'Analysis paused')", context);
  assert.equal(task.paused, true);
  assert.equal(hidden, 0);
  vm.runInContext("pauseForManualControl(task, 'Take control', true)", context);
  assert.equal(hidden, 1);
});
