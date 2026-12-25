'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { requestDesktopDecision, parseDesktopDecision } = require('../desktop-decision');

const valid = '{"status":"continue","summary":"Click the sample button","actions":[{"type":"click","elementId":1}]}';
test('desktop decisions repair provider JSON validation failures once', async () => {
  const calls = [];
  const request = async (...args) => {
    calls.push(args);
    if (calls.length === 1) throw Object.assign(new Error('Invalid JSON'), { code: 'MODEL_JSON_INVALID' });
    return valid;
  };
  assert.equal(await requestDesktopDecision(request, {}, 'key', 'Instructions', [], 'image', null), valid);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][6].responseFormat, 'json');
  assert.equal(calls[1][6].responseFormat, undefined);
  assert.equal(calls[1][6].reasoningEffort, 'low');
});
test('malformed desktop decisions repair once and never execute invalid plans', async () => {
  let calls = 0;
  await assert.rejects(requestDesktopDecision(async () => { calls++; return '{"status":"done","actions":[{}]}'; },
    {}, 'key', '', [], null, null), /invalid desktop plan/);
  assert.equal(calls, 2);
  assert.throws(() => parseDesktopDecision('{"status":"continue","actions":[1,2,3,4]}'));
});
test('desktop provider failures and cancellation do not cause a repair request', async () => {
  let calls = 0;
  const request = async () => { calls++; throw new Error('Provider unavailable'); };
  await assert.rejects(requestDesktopDecision(request, {}, 'key', '', [], null, null), /Provider unavailable/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(requestDesktopDecision(request, {}, 'key', '', [], null, controller.signal), /Provider unavailable/);
  assert.equal(calls, 2);
});
