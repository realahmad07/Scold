'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');

test('Electron main confirms an exact sensitive control and rejects a stale target before Windows input', async () => {
  const handlers = new Map(), listeners = new Map();
  const image = { isEmpty: () => false, getSize: () => ({ width: 1000, height: 800 }), toBitmap: () => Buffer.alloc(1000 * 800 * 4) };
  const source = { id: 'window:321:0', name: 'Mail App', thumbnail: image };
  let allow = false, label = 'Send message', frame = 'frame', dialogs = [], nativeActions = 0;
  const electron = {
    app: { isPackaged: false }, ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => listeners.set(name, fn) },
    desktopCapturer: { getSources: async () => [source] }, nativeImage: {}, screen: { getAllDisplays: () => [] },
    dialog: { showMessageBox: async (_window, options) => { dialogs.push(options); return { response: allow ? 0 : 1 }; } }
  };
  const originalLoad = Module._load;
  try {
    Module._load = function (request, parent, isMain) {
      if (request === 'electron') return electron;
      if (request === 'node:child_process') return { spawn: (_exe, args) => {
        const child = new EventEmitter(); child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
        child.stdout.setEncoding = () => {}; child.stderr.setEncoding = () => {}; child.kill = () => {};
        if (args[0] === '--elements-window') setImmediate(() => {
          child.stdout.write(JSON.stringify({ id: 0, role: 'Button', name: label, x: 5000, y: 3750, width: 1200, height: 500 }) + '\n');
          child.emit('close', 0);
        });
        else child.stdin.on('data', () => setImmediate(() => {
          nativeActions++; child.stdout.write('action:1\nok\n'); child.emit('close', 0);
        }));
        return child;
      } };
      if (request === './model-client') return { providerDestination: () => 'fixture', requestModel: async () => '' };
      if (request === './desktop-decision') return { requestDesktopDecision: async () =>
        JSON.stringify({ status: 'continue', actions: [{ type: 'click', x: 510, y: 310 }], summary: 'Click the visible control.' }) };
      if (request === './decision-models') return { parseDecision: raw => JSON.parse(raw) };
      if (request === './outcome-verification') return { verifyDesktopOutcome: async () => ({ complete: true }) };
      if (request === './desktop-context') return { rankVisibleControls: () => [], useDeliberateDecision: () => false };
      if (request === './desktop-workflow') return { sensitive: /delete|password/i };
      if (request === './frame-observer') return { frameSignature: () => frame,
        frameDifference: (before, after) => before === after ? 0 : 0.5,
        meaningfulFrameChange: (before, after) => before !== after, maskFrameSignature: value => value,
        watchSelectedFrame: () => () => {} };
      if (request === './window-preview') return {
        captureWindowPreview: async () => ({ source, thumbnail: image, frameSource: 'thumbnail' }),
        preparePreview: () => ({ width: 1000, height: 800, dataUrl: 'data:image/jpeg;base64,AA==' }),
        PREVIEW_MAX_WIDTH: 1024, PREVIEW_MAX_HEIGHT: 640
      };
      return originalLoad.call(this, request, parent, isMain);
    };
    delete require.cache[require.resolve('../desktop')];
    const registerDesktop = require('../desktop');
    registerDesktop({ readSettings: () => ({ provider: 'fixture' }), modelKey: async () => 'unused',
      getWindows: () => ({ agentWindow: {} }) });

    async function planSensitiveClick() {
      const capture = await handlers.get('fluffy:desktop:capture-preview')(null, source.id);
      const result = await handlers.get('fluffy:desktop:analyze-window')({ sender: { id: 7 } },
        { captureId: capture.captureId, prompt: 'Send this message.' });
      assert.equal(JSON.parse(result.output).status, 'continue');
      return () => handlers.get('fluffy:desktop:execute-actions')({ sender: { id: 7, isDestroyed: () => false, send() {} } }, {
        captureId: result.captureId, sourceId: source.id, width: result.width, height: result.height,
        executionId: 'sensitive-action', actions: [{ type: 'click', x: 510, y: 310 }]
      });
    }

    allow = false;
    await assert.rejects((await planSensitiveClick())(), /cancelled/);
    assert.equal(nativeActions, 0);
    assert.match(dialogs.at(-1).detail, /Control: Send message/);

    allow = true;
    label = 'Send message';
    const result = await (await planSensitiveClick())();
    assert.equal(result.count, 1);
    assert.equal(nativeActions, 1);

    label = 'Send message';
    const changedScreen = await planSensitiveClick();
    frame = 'new-screen';
    await assert.rejects(changedScreen(), /changed after its preview/);
    assert.equal(nativeActions, 1);
    frame = 'frame';

    label = 'Send message';
    const staleExecution = await planSensitiveClick();
    label = 'Different button';
    await assert.rejects(staleExecution(), /changed after approval/);
    assert.equal(nativeActions, 1);
  } finally {
    Module._load = originalLoad;
    delete require.cache[require.resolve('../desktop')];
  }
});
