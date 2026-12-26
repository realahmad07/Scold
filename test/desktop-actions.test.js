'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const DesktopActions = require('../desktop-actions');

test('desktop actions support cross-application keyboard navigation', () => {
  assert.ok(DesktopActions.keys.includes('ALT+TAB'));
  assert.ok(DesktopActions.keys.includes('ALT+F4'));
  assert.deepEqual(DesktopActions.validateActions([{ type: 'key', key: 'ALT+TAB' }], 1600, 900), [
    { type: 'key', key: 'ALT+TAB' }
  ]);
});

test('full-display pointer positions validate against preview dimensions', () => {
  assert.deepEqual(DesktopActions.validateActions([
    { type: 'click', x: 1599, y: 899 },
    { type: 'drag', x: 0, y: 0, toX: 1599, toY: 899 },
    { type: 'scroll', direction: 'down', amount: 2, x: 800, y: 450 }
  ], 1600, 900).length, 3);
  assert.throws(() => DesktopActions.validateActions([{ type: 'click', x: 1600, y: 900 }], 1600, 900), /unsupported or out-of-window/);
});

test('action lists stay small and typed text is bounded', () => {
  assert.throws(() => DesktopActions.validateActions(Array.from({ length: 11 }, () => ({
    type: 'key', key: 'ALT+TAB'
  })), 1600, 900), /empty or too large/);
  assert.throws(() => DesktopActions.validateActions([{ type: 'type', text: 'x'.repeat(8001) }], 1600, 900), /unsupported or out-of-window/);
});

test('accessibility actions accept grounded preview points and reject incomplete or out-of-window points', () => {
  assert.deepEqual(DesktopActions.validateActions([
    { type: 'uia_click', elementId: 2, expectedName: 'Apply', x: 48.4, y: 32.8 },
    { type: 'uia_type', elementId: 3, expectedName: 'Search', text: 'local sample', x: 80, y: 90 }
  ], 1600, 900), [
    { type: 'uia_click', elementId: 2, expectedName: 'Apply', x: 48, y: 33 },
    { type: 'uia_type', elementId: 3, expectedName: 'Search', text: 'local sample', x: 80, y: 90 }
  ]);
  assert.throws(() => DesktopActions.validateActions([
    { type: 'uia_click', elementId: 2, expectedName: 'Apply', x: 1600, y: 100 }
  ], 1600, 900), /unsupported or out-of-window/);
  assert.throws(() => DesktopActions.validateActions([
    { type: 'uia_type', elementId: 3, expectedName: 'Search', text: 'local sample', x: 20 }
  ], 1600, 900), /unsupported or out-of-window/);
});

test('text selection requires a named control and foreground input', () => {
  const action = { type: 'uia_select_text', elementId: 2, expectedName: 'Document', text: 'Unique phrase', x: 80, y: 90 };
  assert.deepEqual(DesktopActions.validateActions([action], 1600, 900), [action]);
  assert.match(DesktopActions.strictBackgroundIssue([action], [{ id: 2, name: 'Document', strictBackgroundSupported: true }]), /foreground/);
  for (const invalid of [{ ...action, text: '' }, { ...action, text: 'x'.repeat(501) }, { ...action, expectedName: '' }, { ...action, x: 1600 }])
    assert.throws(() => DesktopActions.validateActions([invalid], 1600, 900));
});

test('accessible scrolling validates direction, amount and foreground scope', () => {
  const action = { type: 'uia_scroll', elementId: 3, expectedName: 'Results', direction: 'down', amount: 2, x: 80, y: 90 };
  assert.deepEqual(DesktopActions.validateActions([action], 1600, 900), [action]);
  assert.match(DesktopActions.strictBackgroundIssue([action], []), /foreground/);
  for (const invalid of [{ ...action, direction: 'next' }, { ...action, amount: 0 }, { ...action, amount: 5 }, { ...action, elementId: 60 }])
    assert.throws(() => DesktopActions.validateActions([invalid], 1600, 900));
});
