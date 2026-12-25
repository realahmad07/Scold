'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { TaskStateMachine } = require('../task-state-machine');
const source = fs.readFileSync(path.join(__dirname, '..', 'agent-tools.js'), 'utf8');
const chooseRunAction = source.match(/function chooseRunAction\([\s\S]*?\n\}/)?.[0];
const stopAgentRun = source.match(/function stopAgentRun\(\) \{[\s\S]*?\n\}/)?.[0];

function element() {
  return {
    children: [], dataset: {},
    append(...items) { this.children.push(...items); },
    remove() { this.removed = true; }
  };
}

function harness() {
  const events = [], cancellations = [], checkpoints = [];
  const stateMachine = new TaskStateMachine('thinking', event => events.push(event.to));
  const run = {
    taskId: 'approval-test', stopped: false, stateMachine,
    transitionPhase: (state, detail) => stateMachine.transition(state, detail)
  };
  const context = vm.createContext({
    activeAgentRun: run,
    document: { createElement: element },
    window: { fluffy: { cancelAgentTask: id => cancellations.push(id) } },
    saveAgentTaskCheckpoint: (_run, state) => checkpoints.push(state)
  });
  vm.runInContext(stopAgentRun + '\n' + chooseRunAction, context);
  return { context, run, stateMachine, events, cancellations, checkpoints };
}

test('shared approval prompt records waiting and execution states', async () => {
  const h = harness(), container = element();
  const pending = vm.runInContext("chooseRunAction(testContainer, 'Run step', activeAgentRun)",
    Object.assign(h.context, { testContainer: container }));
  assert.equal(h.stateMachine.state, 'waiting_for_approval');
  const [approve] = container.children[0].children;
  approve.onclick();
  assert.equal(await pending, true);
  assert.equal(h.stateMachine.state, 'executing');
  assert.deepEqual(h.events, ['waiting_for_approval', 'executing']);
});

test('stopping from an approval prompt interrupts and pauses the task', async () => {
  const h = harness(), container = element();
  const pending = vm.runInContext("chooseRunAction(testContainer, 'Send content', activeAgentRun)",
    Object.assign(h.context, { testContainer: container }));
  assert.equal(h.stateMachine.state, 'waiting_for_approval');
  const [, stop] = container.children[0].children;
  stop.onclick();
  assert.equal(await pending, false);
  assert.equal(h.run.stopped, true);
  assert.equal(h.stateMachine.state, 'paused');
  assert.deepEqual(h.events, ['waiting_for_approval', 'interrupted', 'paused']);
  assert.deepEqual(h.cancellations, ['approval-test']);
  assert.deepEqual(h.checkpoints, ['paused']);
});
