'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { TaskStateMachine, taskStates } = require('../task-state-machine');

test('task states distinguish planning, execution, observation, verification and recovery', () => {
  const events = [], task = new TaskStateMachine('idle', event => events.push(event));
  for (const state of ['thinking', 'planning', 'executing', 'observing', 'verifying', 'recovering', 'planning', 'executing', 'observing', 'completed'])
    task.transition(state, 'fixture');
  assert.equal(task.state, 'completed');
  assert.equal(events.length, 10);
  assert.deepEqual(events.map(event => event.sequence), Array.from({ length: 10 }, (_, index) => index + 1));
  assert.ok(taskStates.includes('waiting_for_approval'));
  assert.ok(taskStates.includes('listening'));
});

test('task state machine rejects impossible transitions and terminal task reuse', () => {
  const task = new TaskStateMachine();
  assert.throws(() => task.transition('completed'), /Invalid task transition/);
  task.transition('thinking'); task.transition('planning'); task.transition('completed');
  assert.throws(() => task.transition('planning'), /Invalid task transition/);
  assert.throws(() => new TaskStateMachine('unknown'), /Unknown task state/);
});

test('approval and interruption transitions stay explicit', () => {
  const task = new TaskStateMachine();
  task.transition('thinking'); task.transition('planning'); task.transition('waiting_for_approval');
  task.transition('executing'); task.transition('interrupted'); task.transition('paused');
  assert.equal(task.state, 'paused');
});
