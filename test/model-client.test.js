'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { presets, providerConfig, providerDestination, requestModel, MAX_RETRIES, REQUEST_TIMEOUT_MS } = require('../model-client');

test('Groq is configured as an OpenAI-compatible provider', () => {
  assert.equal(presets.groq.base, 'https://api.groq.com/openai/v1');
  assert.equal(presets.groq.mode, 'chat-completions');
  const config = providerConfig({ provider: 'groq' });
  assert.equal(config.model, 'qwen/qwen3.8-27b');
  assert.equal(config.mode, 'chat-completions');
  assert.equal(providerDestination({ provider: 'groq' }), 'api.groq.com');
});

test('Gemini uses its native generate-content endpoint and current default model', () => {
  const config = providerConfig({ provider: 'gemini' });
  assert.equal(config.mode, 'generate-content');
  assert.equal(config.base, 'https://generativelanguage.googleapis.com/v1beta');
  assert.equal(config.model, 'gemini-3.8-flash');
});

test('retry and request timeout policies are bounded', () => {
  assert.equal(MAX_RETRIES, 2);
  assert.equal(REQUEST_TIMEOUT_MS, 90000);
});

test('Gemini agent requests require JSON output when requested', async () => {
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{"reply":"Created it.","steps":[],"continue":false}' }] } }] })
    };
  };
  try {
    const output = await requestModel(
      { provider: 'gemini', model: 'gemini-3.8-flash' },
      'test-only-key', 'Return a plan as JSON.', [{ role: 'user', content: 'Create a document.' }],
      null, null, { responseFormat: 'json' }
    );
    assert.equal(output, '{"reply":"Created it.","steps":[],"continue":false}');
    assert.equal(request.options.headers['x-goog-api-key'], 'test-only-key');
    assert.equal(JSON.parse(request.options.body).generationConfig.responseMimeType, 'application/json');
  } finally {
    global.fetch = originalFetch;
  }
});

test('Gemini chat requests keep free-form output by default', async () => {
  const originalFetch = global.fetch;
  let requestBody;
  global.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hello!' }] } }] }) };
  };
  try {
    const output = await requestModel(
      { provider: 'gemini', model: 'gemini-3.8-flash' }, 'test-only-key', 'Be conversational.',
      [{ role: 'user', content: 'Hi.' }]
    );
    assert.equal(output, 'Hello!');
    assert.equal(requestBody.generationConfig, undefined);
  } finally {
    global.fetch = originalFetch;
  }
});
