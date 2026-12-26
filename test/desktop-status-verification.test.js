'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { recordStatusClick, verifyStatusClick } = require('../desktop-status-verification');
const { findTargetForAction } = require('../desktop-safety');
const goal = 'In the selected Windows app, click the Run sample button and verify the status changes to Completed.';
const before = [
  { id: 1, role: 'Text', name: 'Ready', x: 10, y: 30, width: 40, height: 15 },
  { id: 2, role: 'Button', name: 'Run sample', x: 10, y: 60, width: 80, height: 20 }
];
const click = [{ type: 'uia_click', elementId: 2, expectedName: 'Run sample' }];
test('verifies an observed status change after the exact requested control was clicked', () => {
  const record = recordStatusClick(goal, click, findTargetForAction, before);
  const after = [{ ...before[0], name: 'Completed', width: 70 }, before[1]];
  assert.match(verifyStatusClick(goal, record, after), /visible status changed to Completed/);
  assert.equal(verifyStatusClick(goal, record, before), null);
  assert.equal(verifyStatusClick(goal, record, [...after, after[0]]), null);
  assert.equal(verifyStatusClick(goal, record, [{ ...after[0], y: 100 }]), null);
});
test('does not verify compound goals, preexisting results, or a different control', () => {
  assert.equal(recordStatusClick(goal + ' Then send an email.', click, findTargetForAction, before), null);
  assert.equal(recordStatusClick(goal, [{ ...click[0], expectedName: 'Other' }], findTargetForAction, before), null);
  assert.equal(recordStatusClick(goal, click, findTargetForAction, [...before, { ...before[0], name: 'Completed' }]), null);
  const record = recordStatusClick(goal, click, findTargetForAction, before);
  assert.equal(verifyStatusClick(goal.replace('Completed', 'Saved'), record, [{ ...before[0], name: 'Saved' }]), null);
});
