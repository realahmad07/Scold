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

test('Clear all chats removes active per-space conversations and archived chats only after confirmation', () => {
  const clear = sessions.match(/function clearAllChatHistory\(\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(html, /id="clear-all-chats"/);
  assert.match(clear, /window\.confirm/);
  assert.match(clear, /fluffy-conversation:/);
  assert.match(clear, /removeItem\('fluffy-archives'\)/);
  assert.match(clear, /conversationStorageKey\(\)/);
  assert.doesNotMatch(clear, /removeItem\('fluffy-spaces'\)/);
});

test('Chat messages and pending assistant responses have lightweight motion', () => {
  assert.match(app, /answer\.classList\.add\('is-pending'\)/);
  assert.match(app, /answer\.classList\.remove\('is-pending'\)/);
  assert.match(css, /@keyframes scold-message-enter/);
  assert.match(css, /@keyframes scold-thinking/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test('Header New chat is always available outside the collapsed sidebar', () => {
  assert.match(html, /id="header-new-chat"/);
  assert.match(html, /id="new-chat"/);
});
