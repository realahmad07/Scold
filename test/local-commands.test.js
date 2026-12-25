'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLocalCommand } = require('../local-commands');

test('local help, time, date, clipboard and app commands parse without routing ordinary chat', () => {
  assert.match(parseLocalCommand('/LOCAL HELP').text, /\/local open APP/);
  assert.equal(parseLocalCommand('/local time', new Date('2025-01-02T03:04:00Z')).type, 'reply');
  assert.equal(parseLocalCommand('/local date', new Date('2025-01-02T03:04:00Z')).type, 'reply');
  assert.deepEqual(parseLocalCommand('/local clipboard'), { type: 'clipboard' });
  assert.deepEqual(parseLocalCommand('/local open Notepad'), { type: 'open', name: 'Notepad' });
  assert.equal(parseLocalCommand('Please open Notepad'), null);
  assert.equal(parseLocalCommand(''), null);
});

test('local app command bounds the requested application name', () => {
  assert.equal(parseLocalCommand('/local open ' + 'x'.repeat(100)).name.length, 100);
  assert.equal(parseLocalCommand('/local open ' + 'x'.repeat(101)), null);
});
