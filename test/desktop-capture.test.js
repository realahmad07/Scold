'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

test('window capture retries incomplete labels and compares frames from the same source', async () => {
  const handlers = new Map(), listeners = new Map();
  const image = tag => ({
    tag, isEmpty: () => false, getSize: () => ({ width: 32, height: 24 }),
    toBitmap: () => { const bytes = Buffer.alloc(32 * 24 * 4); bytes[4] = 255; return bytes; },
    toJPEG: () => Buffer.from('image')
  });
  const thumbnail = image('thumbnail'), native = image('native');
  let scans = 0, initialFrame, readFrame, notifyFrameChange, currentThumbnail = thumbnail, requests = 0;
  const electron = {
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => listeners.set(name, fn) },
    desktopCapturer: { getSources: async () => [{ id: 'window:123:0', name: 'Fixture', thumbnail: currentThumbnail }] },
    nativeImage: { createFromBuffer: () => native },
    screen: { getAllDisplays: () => [] }, app: {}
  };
  function spawn(_exe, args) {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
    child.stderr = new EventEmitter(); child.stderr.setEncoding = () => {};
    child.kill = () => {};
    setImmediate(() => {
      if (args[0] === '--elements-window') {
        const label = ++scans === 1 ? { id: 0, role: 'Button', name: 'File', x: 0, y: 0, width: 100, height: 100 }
          : { id: 0, role: 'Button', name: 'Run sample', x: 100, y: 100, width: 100, height: 100 };
        child.stdout.emit('data', JSON.stringify(label) + '\n');
      } else if (args[0] === '--capture') child.stdout.emit('data', Buffer.from('png'));
      child.emit('close', 0);
    });
    return child;
  }
  const original = Module._load;
  let register;
  try {
    Module._load = function (name, parent, isMain) {
      if (name === 'electron') return electron;
      if (name === 'node:child_process') return { spawn };
      if (name === './frame-observer') return {
        frameSignature: value => value.tag,
        frameDifference: (a, b) => a == null || b == null ? null : a === b ? 0 : 1,
        meaningfulFrameChange: (a, b) => a !== b,
        watchSelectedFrame: (initial, read, onChange) => {
          initialFrame = initial; readFrame = read; notifyFrameChange = onChange; return () => {};
        }
      };
      if (name === './desktop-decision') return {
        requestDesktopDecision: async () => { requests++; return '{"status":"continue","actions":[],"summary":"Inspect"}'; }
      };
      return original.call(this, name, parent, isMain);
    };
    delete require.cache[require.resolve('../desktop')];
    register = require('../desktop');
  } finally { Module._load = original; }
  register({ readSettings: () => ({ provider: 'groq' }), modelKey: async () => 'test' });
  const capture = await handlers.get('fluffy:desktop:capture-preview')(null, 'window:123:0');
  assert.equal(scans, 2);
  assert.equal(capture.elements[0].name, 'Run sample');
  await handlers.get('fluffy:desktop:analyze-window')({ sender: { id: 1 } }, { captureId: capture.captureId, prompt: 'Run the sample and report the result' });
  assert.equal(initialFrame, 'thumbnail');
  assert.equal(await readFrame(), 'thumbnail');
  const waitForChange = handlers.get('fluffy:desktop:wait-for-change');
  const changedWait = waitForChange({ sender: { id: 1 } }, { captureId: capture.captureId, waitId: 'changed', timeoutMs: 1000 });
  await new Promise(resolve => setImmediate(resolve));
  notifyFrameChange('changed');
  assert.deepEqual(await changedWait, { status: 'changed' });
  const cancelledWait = waitForChange({ sender: { id: 1 } }, { captureId: capture.captureId, waitId: 'cancelled', timeoutMs: 1000 });
  await new Promise(resolve => setImmediate(resolve));
  listeners.get('fluffy:desktop:cancel-wait')({ sender: { id: 1 } }, 'cancelled');
  assert.deepEqual(await cancelledWait, { status: 'cancelled' });
  const timedWait = await waitForChange({ sender: { id: 1 } }, { captureId: capture.captureId, waitId: 'timed', timeoutMs: 1 });
  assert.deepEqual(timedWait, { status: 'timeout' });
  await assert.rejects(waitForChange({ sender: { id: 1 } }, { captureId: capture.captureId, waitId: 'x'.repeat(101) }), /valid wait ID/);
  const plain = await handlers.get('fluffy:desktop:capture-preview')(null, 'window:123:0');
  const direct = await handlers.get('fluffy:desktop:analyze-window')({ sender: { id: 1 } }, { captureId: plain.captureId, prompt: 'Click Run sample', backgroundControl: true });
  assert.equal(direct.direct, 'Pressed “Run sample”.');
  assert.equal(JSON.parse(direct.output).actions[0].expectedName, 'Run sample');
  assert.equal(requests, 1, 'a plain command with one match needs no model');
  const stale = await handlers.get('fluffy:desktop:capture-preview')(null, 'window:123:0');
  currentThumbnail = image('changed');
  await assert.rejects(handlers.get('fluffy:desktop:analyze-window')({ sender: { id: 1 } },
    { captureId: stale.captureId, prompt: 'Run the sample and report the result' }), /changed during analysis/);
  assert.equal(requests, 1, 'stale preview must not be sent to the model');
});
