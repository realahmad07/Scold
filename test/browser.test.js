'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateWebUrl, normalizeKey, scoreYouTubeResult, browserCandidates } = require('../browser');
const DesktopActions = require('../desktop-actions');

test('accepts only ordinary HTTP and HTTPS browser URLs', () => {
  assert.equal(validateWebUrl('https://example.com/path'), 'https://example.com/path');
  assert.equal(validateWebUrl('http://localhost:3000'), 'http://localhost:3000/');
  assert.throws(() => validateWebUrl('javascript:alert(1)'), /HTTP and HTTPS/);
  assert.throws(() => validateWebUrl('file:///C:/secret.txt'), /HTTP and HTTPS/);
  assert.throws(() => validateWebUrl('https://user:pass@example.com'), /HTTP and HTTPS/);
});

test('normalizes browser shortcuts including Ctrl+L and Ctrl+Shift+T', () => {
  assert.deepEqual(normalizeKey('Ctrl+L'), { key: 'L', code: 'KeyL', windowsVirtualKeyCode: 76, modifiers: 2 });
  assert.deepEqual(normalizeKey('CTRL+SHIFT+T'), { key: 'T', code: 'KeyT', windowsVirtualKeyCode: 84, modifiers: 10 });
  assert.equal(normalizeKey('Enter').windowsVirtualKeyCode, 13);
  assert.throws(() => normalizeKey('Ctrl+Unknown'), /Unsupported browser key/);
});

test('ranks YouTube candidates using both artist and title tokens', () => {
  assert.equal(scoreYouTubeResult('Karan Aujla Kya Baat Aa', 'Kya Baat Aa Official Video', 'Karan Aujla'), 1);
  assert.ok(scoreYouTubeResult('Karan Aujla Kya Baat Aa', 'Kya Baat Aa', 'Unknown') < 1);
  assert.equal(scoreYouTubeResult('Karan Aujla Kya Baat Aa', 'Other song', 'Different artist'), 0);
});

test('prefers the requested browser when constructing Windows executable candidates', () => {
  const env = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\Test\\AppData\\Local' };
  const chrome = browserCandidates('chrome', env);
  const edge = browserCandidates('edge', env);
  assert.match(chrome[0], /Google/);
  assert.match(edge[0], /Microsoft/);
});

test('desktop local parser accepts useful browser keyboard shortcuts', () => {
  assert.deepEqual(DesktopActions.parseCommand('press ctrl+l'), [{type:'key',key:'CTRL+L'}]);
  assert.deepEqual(DesktopActions.parseCommand('press ctrl+shift+t'), [{type:'key',key:'CTRL+SHIFT+T'}]);
  assert.deepEqual(DesktopActions.parseCommand('press ctrl+tab'), [{type:'key',key:'CTRL+TAB'}]);
});
