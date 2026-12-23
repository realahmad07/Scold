'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createChrome() {
  const calls = { maximized: 0, minimized: 0, hidden: 0 };
  const classes = new Set(['sidebar-collapsed']);
  const elements = new Map();
  const sidebarAttributes = {};
  let windowStateListener;

  function element(selector) {
    if (!elements.has(selector)) {
      const listeners = {};
      const attributes = {};
      const button = {
        title: '', textContent: '', dataset: {}, listeners, attributes,
        inert: false,
        classList: {
          toggle: (name, active) => active ? classes.add(name) : classes.delete(name),
          contains: name => classes.has(name)
        },
        setAttribute: (name, value) => {
          attributes[name] = value;
          if (selector === '#sidebar') sidebarAttributes[name] = value;
        },
        addEventListener: (name, listener) => { listeners[name] = listener; },
        querySelector: () => ({ innerHTML: '' })
      };
      elements.set(selector, button);
    }
    return elements.get(selector);
  }

  const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const stateSource = source.match(/function setSidebarOpen\(open\) \{[\s\S]*?\n\}/)?.[0];
  const maximizeSource = source.match(/function updateMaximizeControl\(state\) \{[\s\S]*?\n\}/)?.[0];
  const initSource = source.match(/function initializeWindowControls\(\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(stateSource && maximizeSource && initSource, 'window-control functions exist');

  const context = {
    $: selector => selector === '.suggestion-card' ? [] : element(selector),
    toast: () => {},
    setSidebarOpen: undefined,
    window: {
      addEventListener: () => {},
      fluffy: {
        toggleMaximize: async () => { calls.maximized++; return { maximized: true }; },
        getWindowState: async () => ({ maximized: false }),
        onWindowState: callback => { windowStateListener = callback; },
        minimizeAgent: async () => { calls.minimized++; },
        hideAgent: async () => { calls.hidden++; }
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(`${stateSource}\n${maximizeSource}\n${initSource}`, context);
  context.initializeWindowControls();
  return { calls, classes, element, sidebarAttributes, getWindowStateListener: () => windowStateListener };
}

test('menu, maximize, minimize and close controls invoke their independent actions', async () => {
  const ui = createChrome();
  await Promise.resolve();

  await ui.element('#expand').listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(ui.calls.maximized, 1);
  assert.equal(ui.element('#expand').title, 'Restore window');
  assert.equal(ui.element('#expand').attributes['aria-pressed'], 'true');
  assert.equal(ui.classes.has('is-maximized'), true);
  assert.equal(ui.classes.has('sidebar-collapsed'), true, 'maximizing must not toggle the menu');

  ui.element('#sidebar-toggle').listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(ui.classes.has('sidebar-collapsed'), false);
  assert.equal(ui.element('#sidebar-toggle').title, 'Close workspace menu');
  assert.equal(ui.sidebarAttributes['aria-hidden'], 'false');

  ui.element('#sidebar-toggle').listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(ui.classes.has('sidebar-collapsed'), true);
  assert.equal(ui.element('#sidebar-toggle').attributes['aria-expanded'], 'false');

  await ui.element('#window-minimize').listeners.click({ preventDefault() {}, stopPropagation() {} });
  await ui.element('#window-hide').listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(ui.calls.minimized, 1);
  assert.equal(ui.calls.hidden, 1);
});

test('native window-state events switch the maximize control into restore mode', () => {
  const ui = createChrome();
  ui.getWindowStateListener()({ maximized: true });
  assert.equal(ui.element('#expand').title, 'Restore window');
  ui.getWindowStateListener()({ maximized: false });
  assert.equal(ui.element('#expand').title, 'Maximize window');
  assert.equal(ui.classes.has('is-maximized'), false);
});

test('Electron main and preload expose native maximize and restore operations', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  assert.match(main, /ipcMain\.handle\('fluffy:window:toggle-maximize'/);
  assert.match(main, /agentWindow\.maximize\(\)/);
  assert.match(main, /agentWindow\.unmaximize\(\)/);
  assert.match(preload, /toggleMaximize: \(\) => invoke\('window:toggle-maximize'\)/);
  assert.match(preload, /onWindowState: callback => listen\('window:state', callback\)/);
});
