'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { presets, providerConfig, providerDestination, requestModel, formatProviderError, MAX_RETRIES, REQUEST_TIMEOUT_MS } = require('../model-client');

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

test('Gemini high-demand errors explain temporary capacity and safe recovery', () => {
  const message = formatProviderError('gemini', 503, {
    error: { message: 'This model is currently experiencing high demand. Please try again later.' }
  });
  assert.match(message, /temporarily at capacity/i);
  assert.match(message, /not an invalid-API-key error/i);
  assert.match(message, /No desktop actions were run/i);
});

test('Gemini 429 errors are distinguished from temporary 503 capacity failures', () => {
  const message = formatProviderError('gemini', 429, { error: { message: 'Resource exhausted.' } });
  assert.match(message, /HTTP 429/i);
  assert.match(message, /rate or quota limit/i);
});

test('authentication errors point to key and project settings', () => {
  assert.match(formatProviderError('gemini', 401, { error: { message: 'Invalid API key.' } }), /API key/i);
});

test('Groq requests use the provider key with the chat-completions endpoint', async () => {
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'Groq is connected.' } }] }) };
  };
  try {
    const output = await requestModel(
      { provider: 'groq' },
      'test-groq-key',
      'Answer clearly.',
      [{ role: 'user', content: 'Verify the connection.' }]
    );
    assert.equal(output, 'Groq is connected.');
    assert.equal(request.url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(request.options.headers.Authorization, 'Bearer test-groq-key');
    assert.equal(request.body.model, 'qwen/qwen3.8-27b');
  } finally {
    global.fetch = originalFetch;
  }
});
