'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { validateWorkflow, recordedWorkflow, parameters, resolveStep } = require('../workflow');
const { installDemoRecorder } = require('../browser');

test('recording creates reusable parameters without retaining typed values', () => {
  const steps = recordedWorkflow([
    { type: 'navigate', url: 'https://example.com/search?q=private#x' },
    { type: 'field', selector: '#query', label: 'Search', value: 'private' },
    { type: 'click', text: 'Search', selector: '#submit' }
  ]);
  assert.equal(steps[0].url, 'https://example.com/search');
  assert.equal(JSON.stringify(steps).includes('private'), false);
  assert.deepEqual(parameters(steps), [{ name: 'field_1', label: 'Search' }]);
  assert.deepEqual(resolveStep(steps[1], { field_1: 'cats' }), { type: 'type', selector: '#query', text: 'cats', replace: true });
  assert.throws(() => resolveStep(steps[1], {}), /Provide/);
  assert.throws(() => validateWorkflow([{ type: 'navigate', url: 'file:///tmp/a' }]), /web address/);
});

test('page recorder emits field identity without field contents and skips sensitive fields', () => {
  const handlers = {}, events = [];
  const context = vm.createContext({
    window: { scoldDemo: json => events.push(JSON.parse(json)) },
    document: { body: {}, addEventListener: (type, fn) => { handlers[type] = fn; } },
    CSS: { escape: x => x }
  });
  vm.runInContext('(' + installDemoRecorder.toString() + ')()', context);
  const field = { id: 'query', name: '', tagName: 'INPUT', type: 'text', value: 'never record',
    matches: () => true, getAttribute: () => 'Search' };
  handlers.change({ target: field });
  handlers.change({ target: { ...field, id: 'password', type: 'password' } });
  assert.deepEqual(events, [{ type: 'field', selector: '#query', label: 'Search' }]);
});
