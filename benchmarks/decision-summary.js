'use strict';

const { percentile } = require('../quality-metrics');

function summarizeDecisionRows(rows) {
  const completed = rows.filter(row => !row.error);
  const decisionTimes = completed.map(row => row.ms).filter(Number.isFinite);
  const elapsedTimes = rows.map(row => row.ms).filter(Number.isFinite);
  return {
    executed: rows.length,
    completed: completed.length,
    correct: completed.filter(row => row.correct).length,
    attemptedSuccessRate: rows.length ? completed.filter(row => row.correct).length / rows.length : null,
    decisionAccuracy: completed.length
      ? completed.filter(row => row.correct).length / completed.length
      : null,
    failures: rows.filter(row => Boolean(row.error)).length,
    providerBusy: rows.filter(row => row.error === 'provider-busy').length,
    timeouts: rows.filter(row => row.error === 'timeout').length,
    invalidPlans: rows.filter(row => row.error === 'invalid-plan').length,
    requestFailures: rows.filter(row => row.error === 'request-or-plan-failed').length,
    medianMs: percentile(elapsedTimes, .5),
    p95Ms: percentile(elapsedTimes, .95),
    medianDecisionMs: percentile(decisionTimes, .5),
    p95DecisionMs: percentile(decisionTimes, .95),
    calls: rows.reduce((total, row) => total + (row.calls || 0), 0),
    requestRounds: rows.reduce((total, row) => total + (row.requestRounds || 0), 0),
    retries: rows.reduce((total, row) => total + (row.retries || 0), 0)
  };
}

module.exports = { summarizeDecisionRows };
