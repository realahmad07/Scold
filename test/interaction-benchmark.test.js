'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cases, runInteractionCase, summarizeInteractions } = require('../benchmarks/interaction-simulator');

test('interaction fixtures exercise production validation and sensitive review', async () => {
  const rows = [];
  for (const item of cases) rows.push(await runInteractionCase(item));
  const summary = summarizeInteractions(rows);
  assert.equal(summary.passed, cases.length);
  assert.equal(summary.modelCalls, cases.length);
  assert.equal(summary.metrics.action.count, cases.length - 1);
  assert.equal(summary.metrics.answer.count, 1);
  assert.equal(rows.find(row => row.id === 'sensitive').review, true);
});
