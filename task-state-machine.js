'use strict';

const states = new Set([
  'idle', 'listening', 'thinking', 'planning', 'executing', 'waiting_for_approval',
  'observing', 'verifying', 'paused', 'interrupted', 'recovering', 'completed', 'failed'
]);
const transitions = {
  idle: ['listening', 'thinking', 'failed'],
  listening: ['thinking', 'interrupted', 'paused', 'failed'],
  thinking: ['planning', 'executing', 'waiting_for_approval', 'paused', 'interrupted', 'completed', 'failed'],
  planning: ['planning', 'executing', 'waiting_for_approval', 'observing', 'verifying', 'recovering', 'paused', 'interrupted', 'completed', 'failed'],
  executing: ['executing', 'observing', 'waiting_for_approval', 'recovering', 'paused', 'interrupted', 'completed', 'failed'],
  waiting_for_approval: ['executing', 'planning', 'paused', 'interrupted', 'failed'],
  observing: ['planning', 'executing', 'verifying', 'recovering', 'paused', 'interrupted', 'completed', 'failed'],
  verifying: ['planning', 'recovering', 'paused', 'interrupted', 'completed', 'failed'],
  recovering: ['planning', 'observing', 'executing', 'paused', 'interrupted', 'failed'],
  paused: ['thinking', 'planning', 'executing', 'observing', 'interrupted'],
  interrupted: ['thinking', 'planning', 'paused', 'failed', 'completed'],
  completed: [], failed: []
};

class TaskStateMachine {
  constructor(initial = 'idle', onTransition = null) {
    if (!states.has(initial)) throw new Error('Unknown task state.');
    this.state = initial;
    this.onTransition = typeof onTransition === 'function' ? onTransition : null;
    this.sequence = 0;
  }
  transition(next, detail = '') {
    if (!states.has(next)) throw new Error('Unknown task state.');
    if (next === this.state) return { sequence: this.sequence, from: this.state, to: next, detail: String(detail || '').slice(0, 240), unchanged: true };
    if (!transitions[this.state].includes(next)) throw new Error('Invalid task transition: ' + this.state + ' → ' + next + '.');
    const event = { sequence: ++this.sequence, from: this.state, to: next, detail: String(detail || '').slice(0, 240), at: Date.now() };
    this.state = next;
    this.onTransition?.(event);
    return event;
  }
}

const api = { TaskStateMachine, taskStates: [...states] };
if (typeof module === 'object' && module.exports) module.exports = api;
if (typeof globalThis === 'object') globalThis.ScoldTaskStateMachine = api;
