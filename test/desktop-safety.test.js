'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { inspectDesktopActions, executeWithSensitiveReview, sameTarget } = require('../desktop-safety');

const controls = [
  { id: 0, role: 'Button', name: 'Send message', x: 400, y: 300, width: 120, height: 40 },
  { id: 1, role: 'Edit', name: 'Search', x: 10, y: 20, width: 240, height: 32 },
  { id: 2, role: 'Edit', name: 'Password', x: 100, y: 100, width: 200, height: 32 }
];

test('desktop safety identifies sensitive controls from exact UI Automation targets and coordinates', () => {
  const reviews = inspectDesktopActions([
    { type: 'click', x: 410, y: 310 },
    { type: 'uia_type', elementId: 1, expectedName: 'Search', x: 20, y: 20, text: 'weather' }
  ], controls);
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].kind, 'confirm');
  assert.equal(reviews[0].targetName, 'Send message');
  assert.equal(inspectDesktopActions([{ type: 'uia_type', elementId: 2, expectedName: 'Password', x: 110, y: 110, text: 'example' }], controls)[0].kind, 'blocked');
  assert.equal(inspectDesktopActions([{ type: 'type', text: 'gsk_123456789012345678901234567890' }], []).at(0).kind, 'blocked');
  assert.equal(inspectDesktopActions([{ type: 'uia_select_text', elementId: 2, expectedName: 'Password', text: 'example' }], controls)[0].kind, 'blocked');
  assert.equal(inspectDesktopActions([{ type: 'uia_select_text', elementId: 1, expectedName: 'Search', text: 'gsk_123456789012345678901234567890' }], controls)[0].kind, 'blocked');
});

test('desktop action review binds approval to one target and executes in order', async () => {
  const actions = [
    { type: 'click', x: 20, y: 20 },
    { type: 'click', x: 410, y: 310 },
    { type: 'key', key: 'CTRL+S' }
  ];
  const reviews = inspectDesktopActions(actions, controls);
  const calls = [], confirmed = [];
  const completed = await executeWithSensitiveReview(actions, reviews, {
    confirm: async review => { confirmed.push(review.targetName); return true; },
    revalidate: async review => sameTarget(review.target, controls[0]),
    execute: async (segment, offset) => calls.push({ segment, offset })
  });
  assert.equal(completed, 3);
  assert.deepEqual(confirmed, ['Send message']);
  assert.deepEqual(calls.map(call => [call.offset, call.segment.length]), [[0, 1], [1, 1], [2, 1]]);
});

test('declined, stale and credential actions never execute the protected action', async () => {
  const sensitive = [{ type: 'click', x: 410, y: 310 }];
  const reviews = inspectDesktopActions(sensitive, controls);
  const executed = [];
  await assert.rejects(executeWithSensitiveReview(sensitive, reviews, {
    confirm: async () => false, revalidate: async () => true, execute: async segment => executed.push(segment)
  }), /cancelled/);
  await assert.rejects(executeWithSensitiveReview(sensitive, reviews, {
    confirm: async () => true, revalidate: async () => false, execute: async segment => executed.push(segment)
  }), /changed after approval/);
  const blocked = inspectDesktopActions([{ type: 'uia_type', elementId: 2, expectedName: 'Password', x: 110, y: 110, text: 'not-a-secret' }], controls);
  await assert.rejects(executeWithSensitiveReview(sensitive, blocked, {
    confirm: async () => true, revalidate: async () => true, execute: async segment => executed.push(segment)
  }), /will not enter passwords/);
  assert.deepEqual(executed, []);
});
