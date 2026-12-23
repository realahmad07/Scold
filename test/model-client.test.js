'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { presets, providerConfig, providerDestination, MAX_RETRIES, REQUEST_TIMEOUT_MS } = require('../model-client');

test('Groq is configured as an OpenAI-compatible provider', () => {
  assert.equal(presets.groq.base, 'https://api.groq.com/openai/v1');
  assert.equal(presets.groq.mode, 'chat-completions');
  const config = providerConfig({ provider: 'groq' });
  assert.equal(config.model, 'openai/gpt-oss-120b');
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
