'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { ChatStore } = require('../chat-store');

test('SQLite persists separate spaces and ordered archives across reopen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-chats-'));
  const file = path.join(dir, 'chats.sqlite');
  let store = new ChatStore(file);
  try {
    store.setConversation('personal', [{ role: 'user', content: 'Hello' }]);
    store.setConversation('project', [{ role: 'assistant', content: 'Notes' }]);
    store.setArchives([{ id: 'a', title: 'First' }, { id: 'b', title: 'Second' }]);
    store.close(); store = new ChatStore(file);
    assert.equal(store.getConversation('personal')[0].content, 'Hello');
    assert.equal(store.getConversation('project')[0].content, 'Notes');
    assert.deepEqual(store.getArchives().map(x => x.id), ['a', 'b']);
    store.deleteConversation('project');
    assert.equal(store.getConversation('project'), null);
  } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('legacy import is atomic, idempotent and clear prevents resurrection', () => {
  const store = new ChatStore(':memory:');
  try {
    assert.throws(() => store.importLegacy({ conversations: [{ spaceId: 'personal', messages: [] }],
      archives: [{ title: 'Invalid' }] }), /archive ID/);
    assert.equal(store.getConversation('personal'), null);
    assert.equal(store.legacyImported(), false);
    store.importLegacy({ conversations: [{ spaceId: 'personal', messages: [{ content: 'Old' }] }],
      archives: [{ id: 'a', messages: [] }] });
    assert.equal(store.legacyImported(), true);
    store.clearChats();
    store.importLegacy({ conversations: [{ spaceId: 'personal', messages: [{ content: 'Old' }] }] });
    assert.equal(store.getConversation('personal'), null);
    assert.deepEqual(store.getArchives(), []);
  } finally { store.close(); }
});
test('renderer migration removes only legacy chat keys after successful SQLite import', () => {
  const file = fs.readFileSync(path.join(__dirname, '..', 'chat-storage.js'), 'utf8');
  const map = new Map(Object.entries({ 'fluffy-conversation': '[{"content":"old"}]',
    'fluffy-archives': '[{"id":"a"}]', 'fluffy-draft:personal': 'draft', 'fluffy-spaces': '[]' }));
  const storage = { get length() { return map.size; }, key: i => [...map.keys()][i],
    getItem: k => map.get(k) ?? null, removeItem: k => map.delete(k) };
  const store = new ChatStore(':memory:');
  try {
    const ctx = { localStorage: storage, window: { fluffy: { chatStore: (action, ...args) => store[action](...args) } }, toast: () => {} };
    vm.createContext(ctx); vm.runInContext(file, ctx); vm.runInContext('initializeChatStorage()', ctx);
    assert.equal(store.getConversation('personal')[0].content, 'old');
    assert.equal(map.has('fluffy-conversation'), false);
    assert.equal(map.has('fluffy-archives'), false);
    assert.equal(map.get('fluffy-draft:personal'), 'draft');
    assert.equal(map.get('fluffy-spaces'), '[]');
  } finally { store.close(); }
});
test('renderer keeps legacy data when migration fails', () => {
  const file = fs.readFileSync(path.join(__dirname, '..', 'chat-storage.js'), 'utf8');
  const map = new Map([['fluffy-conversation:personal', '{invalid']]);
  const storage = { get length() { return map.size; }, key: i => [...map.keys()][i],
    getItem: k => map.get(k), removeItem: k => map.delete(k) };
  const ctx = { localStorage: storage, window: { fluffy: { chatStore: () => false } }, toast: () => {} };
  vm.createContext(ctx); vm.runInContext(file, ctx); vm.runInContext('initializeChatStorage()', ctx);
  assert.equal(map.has('fluffy-conversation:personal'), true);
});
