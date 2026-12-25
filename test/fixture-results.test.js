'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { waitForJsonLine } = require('../benchmarks/fixture-results');

test('fixture verification waits for a partial result line to finish', async () => {
  let reads = 0;
  const result = await waitForJsonLine(() => {
    reads++;
    return reads < 3 ? '{"reference":"REF-' : '{"reference":"REF-1001"}\n';
  }, 1, { pause: async () => {}, timeoutMs: 50 });

  assert.equal(reads, 3);
  assert.deepEqual(result, { value: { reference: 'REF-1001' }, lineCount: 1 });
});

test('fixture verification fails promptly when the fixture exits before writing', async () => {
  await assert.rejects(
    waitForJsonLine(() => '', 1, { hasExited: () => true, pause: async () => {} }),
    /Fixture exited before its result was written/
  );
});
