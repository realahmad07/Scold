'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { reviseSkill, restoreSkill, MAX_REVISIONS } = require('../skill-revisions');
const { suggestSkill } = require('../skill-discovery');

test('skill edits preserve revisions and restoration creates a new version', () => {
  const first = reviseSkill(null, { name: 'Weekly report', prompt: 'Prepare report', workflow: [{ type: 'click' }] }, 10);
  const second = reviseSkill(first, { ...first, prompt: 'Prepare weekly report' }, 20);
  assert.equal(second.version, 2);
  assert.equal(reviseSkill(second, second, 25).version, 2);
  const restored = restoreSkill(second, 1, 30);
  assert.equal(restored.version, 3);
  assert.equal(restored.prompt, 'Prepare report');
  assert.deepEqual(restored.revisions.map(r => r.version), [1, 2, 3]);
  assert.throws(() => restoreSkill(restored, 99), /no longer available/);
});

test('legacy skills migrate and retained versions remain bounded', () => {
  let skill = { name: 'Report', prompt: 'Original', updatedAt: 5 };
  for (let i = 0; i < 15; i++) skill = reviseSkill(skill, { name: 'Report', prompt: 'Edit ' + i }, i + 10);
  assert.equal(skill.version, 16); assert.equal(skill.revisions.length, MAX_REVISIONS);
  assert.equal(skill.revisions.at(-1).version, 16);
  assert.throws(() => restoreSkill(skill, 1), /no longer available/);
});

test('discovery offers only unique recorded workflow matches', () => {
  const one = { id: 'one', name: 'Weekly report', prompt: 'Prepare financial report', workflow: [{}], version: 2 };
  assert.deepEqual(suggestSkill('Please prepare the weekly report', [one]), { id: 'one', name: 'Weekly report', version: 2 });
  assert.equal(suggestSkill('weekly report', [one, { ...one, id: 'two' }]), null);
  assert.equal(suggestSkill('unrelated question', [one]), null);
  assert.equal(suggestSkill('weekly report', [{ ...one, workflow: null }]), null);
});
