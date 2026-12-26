'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { BrowserController, validateWebUrl, normalizeKey, scoreYouTubeResult, normalizeYouTubeCandidates, browserCandidates } = require('../browser');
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

test('normalizes unexpected YouTube page result shapes to an empty candidate list', () => {
  assert.deepEqual(normalizeYouTubeCandidates({ candidates: [{ title: 'Unexpected wrapper' }] }), []);
  assert.deepEqual(normalizeYouTubeCandidates('temporarily unavailable'), []);
  assert.deepEqual(normalizeYouTubeCandidates([null, 'bad item', { title: 'Usable' }]), [{ title: 'Usable' }]);
});

test('YouTube playback safely reports malformed page candidates and keeps valid playback working', async () => {
  for (const malformed of [{ candidates: [] }, 'temporarily unavailable']) {
    const controller = Object.create(BrowserController.prototype);
    controller.search = async () => ({ site: 'youtube' });
    controller.evaluate = async expression => expression.includes('.length') ? 2 : malformed;
    controller.navigate = async () => assert.fail('A malformed page result must not be opened.');
    const result = await controller.youtubePlay('Karan Aujla Kya Baat Aa');
    assert.deepEqual(result, { found: false, query: 'Karan Aujla Kya Baat Aa', candidates: [] });
  }

  const controller = Object.create(BrowserController.prototype);
  controller.search = async () => ({ site: 'youtube' });
  controller.evaluate = async expression => expression.includes('.length') ? 2 : [
    { title: 'Kya Baat Aa Official Video', channel: 'Karan Aujla', url: 'https://www.youtube.com/watch?v=test', ad: false }
  ];
  let openedUrl = '';
  controller.navigate = async url => { openedUrl = url; };
  controller.media = async () => ({ action: 'play', verified: true });
  const result = await controller.youtubePlay('Karan Aujla Kya Baat Aa');
  assert.equal(openedUrl, 'https://www.youtube.com/watch?v=test');
  assert.equal(result.found, true);
  assert.equal(result.playback.verified, true);
});

test('prefers the requested browser when constructing Windows executable candidates', () => {
  const env = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\Test\\AppData\\Local' };
  const chrome = browserCandidates('chrome', env, 'win32');
  const edge = browserCandidates('edge', env, 'win32');
  assert.match(chrome[0], /Google/);
  assert.match(edge[0], /Microsoft/);
});

test('desktop local parser accepts useful browser keyboard shortcuts', () => {
  assert.deepEqual(DesktopActions.parseCommand('press ctrl+l'), [{type:'key',key:'CTRL+L'}]);
  assert.deepEqual(DesktopActions.parseCommand('press ctrl+shift+t'), [{type:'key',key:'CTRL+SHIFT+T'}]);
  assert.deepEqual(DesktopActions.parseCommand('press ctrl+tab'), [{type:'key',key:'CTRL+TAB'}]);
});
