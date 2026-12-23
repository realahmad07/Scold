'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const app = read('app.js');
const sessions = read('sessions.js');
const html = read('index.html');
const css = read('styles.css');

test('New chat starts directly from the header, sidebar, and keyboard shortcut', () => {
  const chrome = app.match(/function initializeChatChrome\(\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(chrome, /\$\('#new-chat'\)\.onclick = startChat/);
  assert.match(chrome, /\$\('#header-new-chat'\)\.onclick = startChat/);
  assert.match(chrome, /startNewConversation\(\)/);
  assert.doesNotMatch(chrome, /history-open/);
  assert.match(sessions, /function startNewConversation\(\)/);
  assert.match(sessions, /archiveCurrentConversation\(\)/);
  assert.match(sessions, /loadConversation\(\[\]\)/);
});

test('Clear all chats has an explicit in-app confirmation and preserves Spaces', () => {
  const clear = sessions.match(/function clearAllChatHistory\(\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(html, /id="clear-all-chats"/);
  assert.match(html, /id="clear-history-confirmation"/);
  assert.match(html, /id="clear-chats-confirm"/);
  assert.doesNotMatch(clear, /window\.confirm/);
  assert.match(clear, /fluffy-conversation:/);
  assert.match(clear, /fluffy-draft:/);
  assert.match(clear, /fluffy-task-checkpoint:/);
  assert.match(clear, /fluffy-screen-task:/);
  assert.match(clear, /fluffy-archives/);
  assert.match(clear, /fluffy-activity/);
  assert.doesNotMatch(clear, /removeItem\('fluffy-spaces'\)/);
});

test('Chat messages and pending assistant responses have lightweight motion', () => {
  assert.match(app, /answer\.classList\.add\('is-pending'\)/);
  assert.match(app, /answer\?\.classList\.remove\('is-pending'\)/);
  assert.match(css, /@keyframes scold-message-enter/);
  assert.match(css, /@keyframes scold-thinking/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test('Header New chat is always available outside the collapsed sidebar', () => {
  assert.match(html, /id="header-new-chat"/);
  assert.match(html, /id="new-chat"/);
});
