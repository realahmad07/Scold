'use strict';
// Exercises production desktop decision parsing, action validation and review policy.
// The model and application are simulated. No desktop input is sent.
const { performance } = require('node:perf_hooks');
const { requestDesktopDecision } = require('../desktop-decision');
const { validateActions } = require('../desktop-actions');
const { inspectDesktopActions, executeWithSensitiveReview } = require('../desktop-safety');
const { TaskStateMachine } = require('../task-state-machine');
const { percentile } = require('../quality-metrics');

const cases = [
  { id: 'scroll', actions: [{ type: 'scroll', direction: 'down', amount: 1 }] },
  { id: 'find', actions: [{ type: 'key', key: 'CTRL+F' }, { type: 'type', text: 'invoice' }] },
  { id: 'search', actions: [{ type: 'uia_type', elementId: 0, expectedName: 'Search', text: 'weather' },
    { type: 'key', key: 'ENTER' }] },
  { id: 'answer', actions: [] },
  { id: 'select', actions: [{ type: 'uia_select_text', elementId: 1, expectedName: 'Document', text: 'Summary' }] },
  { id: 'sensitive', actions: [{ type: 'uia_click', elementId: 2, expectedName: 'Send message' }] }
];
const controls = [{ id: 0, name: 'Search', role: 'Edit', x: 10, y: 10, width: 100, height: 25 },
  { id: 1, name: 'Document', role: 'Document', x: 10, y: 50, width: 500, height: 400 },
  { id: 2, name: 'Send message', role: 'Button', x: 600, y: 500, width: 100, height: 30 }];

async function runInteractionCase(item, modelDelayMs = 0) {
  const start = performance.now(), clock = () => Math.round((performance.now() - start) * 1000) / 1000;
  const times = { feedback: null, target: null, action: null, answer: null, done: null };
  const machine = new TaskStateMachine();
  let calls = 0, frames = 0, review = false, error = null;
  const state = { scroll: 0, findOpen: false, query: '', submitted: false, selected: '', sent: false };
  try {
    machine.transition('thinking'); times.feedback = clock();
    machine.transition('planning');
    const request = async () => {
      calls++; frames++;
      if (modelDelayMs) await new Promise(resolve => setTimeout(resolve, modelDelayMs));
      return JSON.stringify({ status: item.actions.length ? 'continue' : 'done', actions: item.actions,
        summary: item.actions.length ? 'Perform the requested action' : 'Answer from the visible fixture' });
    };
    const raw = await requestDesktopDecision(request, { provider: 'fixture' }, '', 'Fixture task', [], 'fixture-frame', null);
    const plan = JSON.parse(raw);
    if (plan.actions.length) {
      const actions = validateActions(plan.actions, 800, 600);
      const reviews = inspectDesktopActions(actions, controls);
      review = reviews.some(r => r.kind === 'confirm');
      machine.transition('executing');
      await executeWithSensitiveReview(actions, reviews, {
        confirm: async () => { machine.transition('waiting_for_approval'); machine.transition('executing'); return true; },
        revalidate: async () => true,
        execute: async segment => {
          times.target ??= clock();
          for (const action of segment) {
            if (action.type === 'scroll' && action.direction === 'down') state.scroll += action.amount;
            if (action.type === 'key' && action.key === 'CTRL+F') state.findOpen = true;
            if (action.type === 'type' && state.findOpen) state.query = action.text;
            if (action.type === 'uia_type' && action.expectedName === 'Search') state.query = action.text;
            if (action.type === 'key' && action.key === 'ENTER' && state.query) state.submitted = true;
            if (action.type === 'uia_select_text' && action.expectedName === 'Document') state.selected = action.text;
            if (action.type === 'uia_click' && action.expectedName === 'Send message') state.sent = true;
          }
          times.action ??= clock();
        }
      });
      machine.transition('observing'); machine.transition('verifying');
    }
    const success = ({ scroll: state.scroll === 1, find: state.findOpen && state.query === 'invoice',
      search: state.query === 'weather' && state.submitted, answer: plan.status === 'done',
      select: state.selected === 'Summary', sensitive: review && state.sent })[item.id] === true;
    if (!success) throw Error('Fixture outcome did not match.');
    machine.transition('completed');
    if (!plan.actions.length) times.answer = clock();
  } catch (failure) { error = String(failure.message || failure).slice(0, 160); }
  times.done = clock();
  return { id: item.id, success: !error, error, times, modelCalls: calls, framesToModel: frames, review };
}

function summarizeInteractions(rows) {
  const metrics = {};
  for (const name of ['feedback', 'target', 'action', 'answer', 'done']) {
    const values = rows.map(row => row.times[name]).filter(value => typeof value === 'number');
    metrics[name] = { count: values.length, p50Ms: percentile(values, .5), p95Ms: percentile(values, .95) };
  }
  return { runs: rows.length, passed: rows.filter(row => row.success).length,
    modelCalls: rows.reduce((n, row) => n + row.modelCalls, 0),
    framesToModel: rows.reduce((n, row) => n + row.framesToModel, 0), metrics };
}
module.exports = { cases, runInteractionCase, summarizeInteractions };
