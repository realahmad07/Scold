'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { frameDifference, meaningfulFrameChange, maskFrameSignature, watchSelectedFrame } = require('../frame-observer');

test('local frame comparison ignores masked agent windows and small changes', () => {
  const frame = Array(640).fill(10);
  const masked = maskFrameSignature(frame, [{ x: 0, y: 0, width: 50, height: 50 }],
    { x: 0, y: 0, width: 320, height: 200 });
  const next = masked.map(x => x == null ? null : x);
  assert.equal(masked.filter(x => x === null).length, 25);
  assert.equal(frameDifference(masked, next), 0);
  next[200] = 100;
  assert.ok(frameDifference(masked, next) > 0);
  assert.equal(frameDifference(null, next), null);
});

test('watcher requires two changed samples and stops after notification', async () => {
  const initial = Array(640).fill(0), changed = Array(640).fill(100);
  let samples = 0;
  const reason = await new Promise(resolve => {
    watchSelectedFrame(initial, async () => ++samples === 1 ? initial : changed, resolve, 5);
  });
  assert.equal(reason, 'changed');
  assert.equal(samples, 3);
});

test('watcher can detect a small loading change with a tighter task threshold', async () => {
  const initial = Array(640).fill(0), changed = initial.slice();
  for (let i = 0; i < 12; i++) changed[i] = 100;
  assert.equal(frameDifference(initial, changed), 12 / 640);
  const reason = await new Promise(resolve => watchSelectedFrame(initial, async () => changed, resolve, 5, .012));
  assert.equal(reason, 'changed');
});

test('watcher reports a missing selected window', async () => {
  const reason = await new Promise(resolve => watchSelectedFrame(Array(640).fill(0), async () => null, resolve, 5));
  assert.equal(reason, 'unavailable');
});

test('localized changes are detected while isolated noise and masked areas are ignored', async () => {
  const initial = Array(640).fill(20), changed = initial.slice(), noise = initial.slice();
  for (let y = 5; y < 7; y++) for (let x = 8; x < 11; x++) changed[y * 32 + x] = 100;
  for (const i of [0, 40, 80, 120, 160, 200]) noise[i] = 100;
  assert.ok(frameDifference(initial, changed) < .035);
  assert.equal(meaningfulFrameChange(initial, changed), true);
  assert.equal(meaningfulFrameChange(initial, noise), false);
  const masked = initial.map((v, i) => changed[i] !== v ? null : v);
  assert.equal(meaningfulFrameChange(masked, changed), false);
  assert.equal(meaningfulFrameChange(initial, null), null);
  const reason = await new Promise(resolve => watchSelectedFrame(initial, async () => changed, resolve, 5));
  assert.equal(reason, 'changed');
});

test('capture errors and incompatible frames mark the target unavailable', async () => {
  const initial = Array(640).fill(0);
  for (const read of [async () => { throw Error('capture failed'); }, async () => [0]]) {
    const reason = await new Promise(resolve => watchSelectedFrame(initial, read, resolve, 5));
    assert.equal(reason, 'unavailable');
  }
});

test('a stuck capture is cancelled and stop suppresses late notifications', async () => {
  let aborted = false;
  const reason = await new Promise(resolve => watchSelectedFrame(Array(640).fill(0), signal => {
    signal.addEventListener('abort', () => { aborted = true; });
    return new Promise(() => {});
  }, resolve, 5, .035, 15));
  assert.equal(reason, 'unavailable'); assert.equal(aborted, true);
  let notify = false, started;
  const ready = new Promise(resolve => { started = resolve; });
  const stop = watchSelectedFrame(Array(640).fill(0), signal => {
    started(); return new Promise(resolve => signal.addEventListener('abort', () => resolve(Array(640).fill(100))));
  }, () => { notify = true; }, 5);
  await ready; stop();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(notify, false);
});
