'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const client = require('../model-client');
const { ModelSwitcher } = require('../model-switching');
const { draftMeetingNote } = require('../meeting-notes');

const settings = { provider: 'gemini', model: 'gemini-3.8-flash', autoSwitch: true };
const json = (status, data, headers = {}) => new Response(JSON.stringify(data), { status, headers });
const gemini = text => json(200, { candidates: [{ content: { parts: [{ text }] } }] });
const quota = json(429, { error: { message: 'quota', details: [{ retryDelay: '40s' }] } });
async function scenario(t, answer, configured = ['gemini', 'groq']) {
  const calls = [], original = globalThis.fetch; t.after(() => { globalThis.fetch = original; });
  client.setFallbackKeyProvider(async provider => provider + '-key', () => configured);
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body), call = { host: new URL(url).host, model: body.model || url.match(/models\/([^:]+)/)[1], headers: options.headers, body };
    calls.push(call); return answer(call, calls.length);
  };
  const ask = (more = {}, options = {}) => client.requestModel({ ...settings, ...more }, 'gemini-key', 'Reply.', [{ role: 'user', content: 'Hello' }], null, null, options);
  return { calls, ask };
}

test('used-up models are skipped, then another provider answers with its own key', async t => {
  const told = [];
  const { calls, ask } = await scenario(t, call => call.host.includes('groq') ? json(200, { choices: [{ message: { content: 'from groq' } }] }) : quota.clone());
  assert.equal(await ask({}, { onProviderFallback: name => told.push(name) }), 'from groq');
  assert.deepEqual(calls.map(call => call.model), ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.1-flash-lite', 'qwen/qwen3.8-27b']);
  assert.equal(calls.at(-1).headers.Authorization, 'Bearer groq-key'); assert.equal(calls.at(-1).headers['x-goog-api-key'], undefined);
  assert.equal(calls[0].headers['x-goog-api-key'], 'gemini-key'); assert.ok(calls.at(-1).body.max_tokens >= 1500);
  assert.match(told[0], /^Groq/);
  // The used-up models rest, so the next request goes straight to the one that works.
  calls.length = 0; await ask(); assert.deepEqual(calls.map(call => call.host), ['api.groq.com']);
});

test('switching stays off by default and never reaches a provider without a key', async t => {
  let setup = await scenario(t, () => json(503, { error: { message: 'busy' } }), ['gemini']);
  await assert.rejects(setup.ask(), /None of your connected AI models.*HTTP 503/);
  assert.ok(setup.calls.every(call => call.host === 'generativelanguage.googleapis.com'));
  setup = await scenario(t, () => json(404, { error: { message: 'missing' } }));
  await assert.rejects(setup.ask({ autoSwitch: false })); assert.equal(setup.calls.length, 1);
});

test('a refused key skips that provider, and a faulty request is not sent around', async t => {
  let setup = await scenario(t, call => call.host.includes('groq') ? json(200, { choices: [{ message: { content: 'ok' } }] }) : json(400, { error: { message: 'API key not valid' } }));
  assert.equal(await setup.ask(), 'ok'); assert.equal(setup.calls.length, 2);
  setup = await scenario(t, () => json(400, { error: { message: 'Invalid value at contents' } }));
  await assert.rejects(setup.ask(), /Invalid value/); assert.equal(setup.calls.length, 1);
});

test('models return after their limit resets', () => {
  let now = 0; const switcher = new ModelSwitcher({ now: () => now }), config = client.providerConfig(settings);
  const first = () => switcher.routes(settings, config, client.presets, ['gemini'])[0];
  switcher.failed(first(), Object.assign(new Error('quota'), { status: 429, retryAfterMs: 40000 }));
  assert.equal(first().model, 'gemini-3.7-flash'); now = 41000; assert.equal(first().model, 'gemini-3.8-flash');
  const custom = { provider: 'openai', model: 'mine', apiBase: 'https://example.com/v1' };
  assert.deepEqual(switcher.routes(custom, client.providerConfig(custom), client.presets, []).map(route => route.model), ['mine']);
});

test('sharing prompts name every service, and meeting notes stay with one', async () => {
  client.setFallbackKeyProvider(async () => 'x', () => ['gemini', 'groq']);
  assert.equal(client.providerDestinations(settings), 'generativelanguage.googleapis.com, api.groq.com');
  assert.equal(client.providerDestinations({ ...settings, autoSwitch: false }), 'generativelanguage.googleapis.com');
  let used; await draftMeetingNote(settings, 'k', { consent: true, provider: client.providerDestination(settings), title: 'T', transcript: 'Hi' }, null,
    async value => { used = value; return '{"summary":"s","decisions":[],"actions":[],"followUp":""}'; });
  assert.equal(used.autoSwitch, false);
});
