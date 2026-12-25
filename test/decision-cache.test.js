'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DecisionCache } = require('../decision-cache');

const searchPlan = query => JSON.stringify({ route: 'tools', steps: [{ tool: 'browser_search', args: { query } }] });

test('decision cache keeps only valid read-only browser plans', () => {
  const cache = new DecisionCache();
  cache.put('search', searchPlan('public libraries'));
  assert.equal(cache.get('search'), searchPlan('public libraries'));
  cache.put('chat', JSON.stringify({ route: 'chat', reply: 'hello', steps: [] }));
  cache.put('write', JSON.stringify({ route: 'tools', steps: [{ tool: 'send_email', args: {} }] }));
  cache.put('malformed', '{');
  assert.equal(cache.get('chat'), null);
  assert.equal(cache.get('write'), null);
  assert.equal(cache.get('malformed'), null);
});

test('decision cache expires entries and evicts the oldest at its bound', () => {
  const cache = new DecisionCache(1000, 2);
  cache.put('first', searchPlan('one'));
  cache.put('second', searchPlan('two'));
  cache.put('third', searchPlan('three'));
  assert.equal(cache.get('first'), null);
  assert.equal(cache.get('second'), searchPlan('two'));
  cache.entries.get('second').time = Date.now() - 1001;
  assert.equal(cache.get('second'), null);
  assert.equal(cache.get('third'), searchPlan('three'));
});
