'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { memoryFields, relevantMemories, expiredMemory } = require('../memory-policy');
const { AgentState } = require('../agent-state');
const now = 100 * 86400000;

test('retrieval includes global and matching scoped memories only', () => {
  const rows = [
    { id: 'global', text: 'Use concise replies', scope: 'global' },
    { id: 'project', text: 'Use navy branding', scope: 'project', label: 'North Meadow' },
    { id: 'app', text: 'Use totals row', scope: 'application', label: 'Excel' },
    { id: 'topic', text: 'Invoice reconciliation uses monthly totals', scope: 'topic' },
    { id: 'disabled', text: 'North Meadow', scope: 'global', enabled: false },
    { id: 'old', text: 'North Meadow', scope: 'global', updatedAt: now - 31 * 86400000 }
  ];
  assert.deepEqual(relevantMemories(rows, 'Update North Meadow invoice reconciliation in Excel', 30, now)
    .map(row => row.id).sort(), ['app', 'global', 'project', 'topic']);
  assert.deepEqual(relevantMemories(rows, 'Write a letter', 30, now).map(row => row.id), ['global']);
  assert.equal(expiredMemory(rows[5], 0, now), false);
  assert.throws(() => memoryFields({ text: 'Fact', scope: 'folder' }));
});

test('retention removes expired records on reopening and keeps unrelated context private', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-memory-'));
  try {
    const file = path.join(dir, 'state.json'), state = new AgentState(file);
    state.data.preferences.memoryRetentionDays = 7;
    state.data.memory = [{ id: 'old', text: 'Old secret', scope: 'global', updatedAt: Date.now() - 8 * 86400000 },
      { id: 'new', text: 'North Meadow budget', scope: 'project', label: 'North Meadow', updatedAt: Date.now() }];
    state.save();
    const reopened = new AgentState(file);
    assert.equal(reopened.data.memory.length, 1);
    assert.equal(reopened.context('Write an email'), '');
    assert.match(reopened.context('Review North Meadow'), /budget/);
    assert.equal(JSON.parse(fs.readFileSync(file)).memory.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
