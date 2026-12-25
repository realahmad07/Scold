'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Settings exposes a first-class Groq provider and API key field', () => {
  const html = read('index.html');
  const app = read('app.js');
  const model = read('model-client.js');
  const main = read('main.js');
  assert.ok(html.includes('id="provider"'));
  assert.ok(html.includes('id="api-key"'));
  assert.ok(html.includes('id="api-key-toggle"'));
  assert.ok(html.includes('id="provider-help"'));
  assert.ok(app.includes("groq: 'Groq'"));
  assert.ok(app.includes('Paste your Groq key beginning with gsk_'));
  assert.ok(model.includes("groq: { base: 'https://api.groq.com/openai/v1', mode: 'chat-completions'"));
  assert.ok(main.includes('secretPath(id)'));
  assert.ok(main.includes('new ProviderKeys('));
  assert.ok(read('provider-keys.js').includes('secureStorage.encryptStringAsync'));
  assert.ok(main.includes('configuredProviders: Object.keys(presets)'));
});

test('Settings key visibility control uses a dedicated non-submit button', () => {
  const html = read('index.html');
  const app = read('app.js');
  assert.ok(html.includes('id="api-key-toggle" aria-label="Show API key" aria-pressed="false">Show</button>'));
  assert.ok(app.includes("input.type = reveal ? 'text' : 'password'"));
  assert.ok(app.includes("apiKey: $('#api-key').value"));
});

test('Settings has a direct path to local history management', () => {
  const html = read('index.html');
  const app = read('app.js');
  assert.ok(html.includes('id="settings-history-open"'));
  assert.ok(app.includes("$('#settings-history-open').onclick"));
  assert.ok(app.includes("$('#history-open').click()"));
});

test('history cleanup targets chats without deleting settings or keys', () => {
  const sessions = read('sessions.js');
  const clear = sessions.match(/function clearAllChatHistory\(\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.ok(clear.includes("chatStorage('clearChats')"));
  assert.ok(clear.includes('legacyChatKeys()'));
  assert.ok(!clear.includes('fluffy-activity'));
  assert.ok(!clear.includes('fluffy-task-checkpoint:'));
  assert.ok(!clear.includes('fluffy-screen-task:'));
  assert.ok(!clear.includes('fluffy-settings'));
  assert.ok(!clear.includes('provider-groq'));
  assert.ok(!clear.includes('fluffy-spaces'));
});

test('Groq remains visible when an older main process returns an incomplete provider list', () => {
  const vm = require('node:vm');
  const app = read('app.js');
  const start = app.indexOf('const REQUIRED_PROVIDER_PRESETS = {');
  const end = app.indexOf('\nconst providerLabels', start);
  assert.ok(start >= 0 && end > start, 'renderer fallback provider registry must exist');
  const helper = app.slice(start, end);
  const ensureProviderRegistry = vm.runInNewContext(helper + '; ensureProviderRegistry');
  const settings = { providers: { openai: { base: 'https://api.openai.com/v1' } } };
  const registry = ensureProviderRegistry(settings);
  assert.ok(registry.groq);
  assert.equal(registry.groq.base, 'https://api.groq.com/openai/v1');
  assert.equal(registry.groq.mode, 'chat-completions');
  assert.equal(registry.groq.model, 'qwen/qwen3.8-27b');
  assert.ok(Object.keys(registry).includes('groq'));
});

test('Settings merges its fallback provider registry before populating the selector', () => {
  const app = read('app.js');
  const load = app.slice(app.indexOf("$('#settings-open').onclick"), app.indexOf("$('#companion-image-pick')"));
  assert.ok(load.indexOf('ensureProviderRegistry(settings)') < load.indexOf("$('#provider').replaceChildren"));
});

test('Settings closes immediately and finishes key persistence in the background', () => {
  const app = read('app.js');
  const start = app.indexOf("$('#settings-close').onclick");
  const end = app.indexOf("\ndialog.addEventListener('cancel'", start);
  const handler = app.slice(start, end);
  assert.match(handler, /dialog\.close\(\);\s*saveKeyInBackground\(\);/);
  assert.doesNotMatch(handler, /await\s+flushProviderKey/);
});

test('Settings keeps its close control clear of the Windows title-bar buttons', () => {
  const css = read('workspace-refresh.css');
  assert.match(css, /\.settings-dialog \.settings-heading[^}]*padding: 22px 146px 18px 24px/);
  assert.match(css, /\.settings-dialog \.settings-heading \{ padding: 17px 146px 14px 16px; \}/);
});
