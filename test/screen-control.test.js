'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const { EventEmitter } = require('node:events');
const { resolveDisplayForSource } = require('../desktop-targets');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('screen picker exposes explicit entire-display and single-app scopes', async () => {
  const html = read('index.html');
  const app = read('app.js');
  assert.match(html, /Choose an entire display \(full screen\) or one app window/);
  assert.match(html, /Entire display \(full screen\)<\/strong> controls the selected monitor across all visible apps/);
  assert.match(html, /App window<\/strong> limits control to one selected app/);

  const refreshSource = app.match(/async function refreshWindows\(\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(refreshSource, 'screen target refresh function exists');

  const select = {
    value: '',
    options: [],
    replaceChildren(...items) {
      this.children = items;
      this.options = items.flatMap(item => item.kind === 'optgroup' ? item.children : [item]);
    }
  };
  const document = {
    createElement(kind) {
      return {
        kind,
        label: '',
        children: [],
        append(...items) { this.children.push(...items); }
      };
    }
  };
  function Option(label, value) { this.label = label; this.text = label; this.value = value; }
  const status = { textContent: '' };
  const context = {
    desktopScope: null,
    desktopRefreshSequence: 0,
    $: selector => selector === '#screen-window-select' ? select : selector === '#screen-target-status' ? status : null,
    window: { fluffy: { listDesktopTargets: async () => ({
      displays: [{ displayId: 'display-7', name: 'Entire display (full screen) · 1920 × 1080' }],
      windows: [{ id: 'window:123:0', name: 'Notepad' }],
      unmappedDisplays: 0
    }) } },
    document,
    Option,
    toast: () => {}
  };
  vm.createContext(context);
  await vm.runInContext(refreshSource + '\nrefreshWindows();', context);

  assert.ok(select.options.some(option => option.value === 'screen:display-7' && /Entire display \(full screen\)/.test(option.label)));
  assert.ok(select.options.some(option => option.value === 'window:123:0' && option.label === 'Notepad'));
  assert.equal(select.children.find(item => item.kind === 'optgroup' && item.label.startsWith('Full screen')).children.length, 1);
  assert.match(status.textContent, /Full-screen control is available for 1 display/);
  assert.equal(select.children.find(item => item.kind === 'optgroup' && item.label.startsWith('App window')).children.length, 1);
  context.desktopScope = 'window';
  await vm.runInContext('refreshWindows();', context);
  assert.ok(select.options.some(option => option.value === 'window:123:0'));
  assert.ok(!select.options.some(option => option.value.startsWith('screen:')));
  context.desktopScope = 'display';
  await vm.runInContext('refreshWindows();', context);
  assert.ok(select.options.some(option => option.value === 'screen:display-7'));
  assert.ok(!select.options.some(option => option.value.startsWith('window:')));
});

test('monitor resolution prefers display_id and never mistakes a screen ordinal for a monitor ID', () => {
  const displays = [
    { id: 'display-11', label: 'Second monitor' },
    { id: 'display-22', label: 'Primary monitor' }
  ];
  assert.equal(
    resolveDisplayForSource({ id: 'screen:0:0', display_id: 'display-22' }, displays),
    displays[1],
    'display_id must identify the matching monitor even when source numbering differs'
  );
  assert.equal(
    resolveDisplayForSource({ id: 'screen:0:0', display_id: '' }, displays),
    null,
    'multiple monitors with no display_id must not be mapped by source ordinal'
  );
  assert.equal(
    resolveDisplayForSource({ id: 'screen:0:0', display_id: '' }, [displays[0]]),
    displays[0],
    'a single connected monitor is an unambiguous fallback'
  );
  assert.equal(
    resolveDisplayForSource({ id: 'screen:0:0', display_id: 'stale-id' }, [displays[0]]),
    null,
    'a supplied but unmatched display_id must not be overridden'
  );
});

test('screen task carries full-screen scope through capture and desktop actions', () => {
  const agent = read('screen-agent.js');
  assert.match(agent, /const fullDesktop = selection\.startsWith\('screen:'\)/);
  assert.match(agent, /task\.fullDesktop\s*\?\s*await window\.fluffy\.captureDesktopScreen\(task\.displayId\)/);
  assert.match(agent, /fullDesktop: task\.fullDesktop, backgroundControl: task\.backgroundControl, displayId: task\.displayId/);
  assert.match(agent, /task\.fullDesktop \? 'Working across the full screen/);
});

test('selected-window control defaults to strict background input and the helper enforces it', () => {
  const html = read('index.html');
  const agent = read('screen-agent.js');
  const desktop = read('desktop.js');
  const native = read('native/FluffyDesktop.cs');
  assert.match(html, /id="strict-background-control" checked/);
  assert.ok(agent.includes("strictBackground: !fullDesktop && $('#background-window-control')?.checked !== false && $('#strict-background-control')?.checked !== false"));
  assert.equal((agent.match(/strictBackground: task\.strictBackground/g) || []).length, 3);
  assert.match(desktop, /strictBackground: payload\?\.strictBackground === true/);
  assert.match(native, /if \(strictBackground && \(action\.type == "uia_click" \|\| action\.type == "uia_type"\)\)/);
  assert.match(native, /SendMessageTimeout\(control, 0x00F5/);
  assert.match(native, /if \(raw == 0\) throw new InvalidOperationException\("This control has no background window handle/);
  assert.match(native, /foregroundAfter != foregroundBefore/);
});

test('full-screen target discovery, capture and action dispatch use the selected display', async () => {
  const handlers = new Map();
  const display = {
    id: 'display-7',
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1.25
  };
  const pixels = Buffer.alloc(1600 * 900 * 4);
  pixels[51 * 4] = 255;
  const thumbnail = {
    isEmpty: () => false,
    getSize: () => ({ width: 1600, height: 900 }),
    toBitmap: () => pixels,
    resize: ({ width, height }) => ({
      getSize: () => ({ width, height }),
      toBitmap: () => Buffer.alloc(width * height * 4),
      toDataURL: () => 'data:image/png;base64,preview'
    }),
    toDataURL: () => 'data:image/png;base64,preview'
  };
  const screenSources = [{
    id: 'screen:0:0',
    display_id: '',
    name: 'Display 1',
    thumbnail
  }];
  const windowSources = [{ id: 'window:123:0', name: 'Notepad', thumbnail }];
  let actionPayload = null; const actionProgress = [];

  const childSpawn = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdout.setEncoding = () => {};
    child.stderr = new EventEmitter();
    child.stderr.setEncoding = () => {};
    child.stdin = new EventEmitter();
    child.stdin.write = input => {
      actionPayload = JSON.parse(input);
      process.nextTick(() => {
        child.stdout.emit('data', actionPayload.reportActionProgress ? 'action:1\nok\n' : 'ok');
        child.emit('close', 0);
      });
    };
    child.kill = () => {};
    return child;
  };

  const electron = {
    app: { isPackaged: false },
    ipcMain: {
      handle: (name, callback) => handlers.set(name, callback),
      on: (name, callback) => handlers.set(name, callback)
    },
    desktopCapturer: {
      getSources: async ({ types }) => types.includes('screen') ? screenSources : windowSources
    },
    nativeImage: { createFromBuffer: () => thumbnail },
    screen: { getAllDisplays: () => [display] }
  };

  const originalLoad = Module._load;
  let registerDesktop;
  try {
    Module._load = function (request, parent, isMain) {
      if (request === 'electron') return electron;
      if (request === 'node:child_process' || request === 'child_process') return { spawn: childSpawn };
      return originalLoad.call(this, request, parent, isMain);
    };
    delete require.cache[require.resolve('../desktop')];
    registerDesktop = require('../desktop');
  } finally {
    Module._load = originalLoad;
  }

  registerDesktop({ readSettings: () => ({ provider: 'openai' }), modelKey: async () => '', getWindows: () => ({}) });

  const targets = await handlers.get('fluffy:desktop:targets')();
  assert.equal(targets.displays.length, 1, 'screen source id fallback should resolve the display');
  assert.equal(targets.displays[0].displayId, 'display-7');
  assert.match(targets.displays[0].name, /^Entire display \(full screen\)/);
  assert.equal(targets.unmappedDisplays, 0);
  assert.equal(targets.windows[0].id, 'window:123:0');

  const capture = await handlers.get('fluffy:desktop:capture-screen')(null, 'display-7');
  assert.equal(capture.scope, 'screen');
  assert.equal(capture.name, 'Entire display (full screen)');
  assert.equal(capture.width, 1024);
  assert.equal(capture.height, 576);

  const sender = { id: 7, isDestroyed: () => false, send: (channel, value) => actionProgress.push({ channel, value }) };
  const result = await handlers.get('fluffy:desktop:execute-actions')( { sender }, {
    captureId: capture.captureId,
    fullDesktop: true,
    displayId: 'display-7',
    width: capture.width,
    height: capture.height,
    executionId: 'batch-1',
    reportActionProgress: true,
    actions: [{ type: 'click', x: 800, y: 450 }]
  });
  assert.deepEqual(result, { count: 1, scope: 'screen', name: 'Full screen' });
  assert.equal(actionPayload.fullDesktop, true);
  assert.equal(actionPayload.screenLeft, 0);
  assert.equal(actionPayload.screenTop, 0);
  assert.equal(actionPayload.screenWidth, 2400);
  assert.equal(actionPayload.screenHeight, 1350);
  assert.equal(actionPayload.reportActionProgress, true);
  assert.equal(actionPayload.actions[0].x, 800);
  assert.deepEqual(actionProgress, [{ channel: 'fluffy:desktop:action-progress', value: { executionId: 'batch-1', completed: 1 } }]);
});
