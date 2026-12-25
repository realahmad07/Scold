'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeDecisionRows } = require('../benchmarks/decision-summary');

test('decision accuracy excludes provider capacity and request failures', () => {
  const summary = summarizeDecisionRows([
    { correct: true, ms: 400, calls: 1, requestRounds: 1, retries: 0 },
    { correct: false, ms: 600, calls: 1, requestRounds: 1, retries: 0 },
    { correct: false, error: 'provider-busy', ms: 500, calls: 1, requestRounds: 2, retries: 0 },
    { correct: false, error: 'invalid-plan', ms: 700, calls: 2, requestRounds: 2, retries: 0 },
    { correct: false, error: 'request-or-plan-failed', ms: 800, calls: 1, requestRounds: 1, retries: 0 }
  ]);

  assert.equal(summary.executed, 5);
  assert.equal(summary.completed, 2);
  assert.equal(summary.correct, 1);
  assert.equal(summary.decisionAccuracy, 0.5);
  assert.equal(summary.attemptedSuccessRate, 0.2);
  assert.equal(summary.providerBusy, 1);
  assert.equal(summary.invalidPlans, 1);
  assert.equal(summary.requestFailures, 1);
  assert.equal(summary.failures, 3);
  assert.equal(summary.calls, 6);
  assert.equal(summary.requestRounds, 7);
  assert.equal(summary.medianDecisionMs, 400);
});

test('empty decision runs report unknown accuracy and null decision latency', () => {
  const summary = summarizeDecisionRows([]);
  assert.equal(summary.decisionAccuracy, null);
  assert.equal(summary.attemptedSuccessRate, null);
  assert.equal(summary.medianDecisionMs, null);
  assert.equal(summary.providerBusy, 0);
});
