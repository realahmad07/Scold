'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMenu() {
  const classes = new Set(['sidebar-collapsed']);
  const elements = new Map();
  const attributes = {};
  let keydownListener;

  function element(selector) {
    if (!elements.has(selector)) {
      const listeners = {};
      elements.set(selector, {
        title: '',
        inert: false,
        listeners,
        classList: {
          toggle: (name, active) => active ? classes.add(name) : classes.delete(name),
          contains: name => classes.has(name)
        },
        setAttribute: (name, value) => { attributes[selector + ':' + name] = value; },
        addEventListener: (name, listener) => { listeners[name] = listener; },
        focus: () => { elements.get(selector).focused = true; }
      });
    }
    return elements.get(selector);
  }

  const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const sidebarSource = source.match(/function setSidebarOpen\(open\) \{[\s\S]*?\n\}/)?.[0];
  const initSource = source.match(/function initializeWindowControls\(\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(sidebarSource && initSource, 'workspace menu functions exist');
  const context = {
    $: element,
    window: {
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      addEventListener: (name, listener) => { if (name === 'keydown') keydownListener = listener; }
    }
  };
  vm.createContext(context);
  vm.runInContext(sidebarSource + '\n' + initSource, context);
  context.initializeWindowControls();
  return { classes, element, attributes, keydown: keydownListener };
}

test('workspace menu opens, closes, updates accessibility state and responds to Escape', () => {
  const ui = createMenu();
  ui.element('#sidebar-toggle').listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(ui.classes.has('sidebar-collapsed'), false);
  assert.equal(ui.element('#sidebar-toggle').title, 'Close workspace menu');
  assert.equal(ui.attributes['#sidebar-toggle:aria-expanded'], 'true');
  assert.equal(ui.attributes['#sidebar:aria-hidden'], 'false');
  ui.keydown({ key: 'Escape' });
  assert.equal(ui.classes.has('sidebar-collapsed'), true);
  assert.equal(ui.element('#sidebar-toggle').focused, true);
  assert.equal(ui.attributes['#sidebar-toggle:aria-expanded'], 'false');
});

test('Windows and Linux use native title-bar controls and retain close-to-tray behavior', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const windowFactory = main.match(/function createAgentWindow\(\) \{[\s\S]*?\n\}/)?.[0] || '';
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  assert.match(windowFactory, /titleBarStyle: 'hidden'/);
  assert.match(windowFactory, /titleBarOverlay: \{[\s\S]*?height: 56/);
  assert.doesNotMatch(windowFactory, /frame:\s*false/);
  assert.doesNotMatch(windowFactory, /transparent:\s*true/);
  assert.match(windowFactory, /agentWindow\.on\('close', event => \{[\s\S]*?event\.preventDefault\(\); agentWindow\.hide\(\);/);
  assert.match(html, /id="sidebar-toggle"/);
  assert.doesNotMatch(html, /id="(?:window-minimize|expand|window-hide)"/);
  assert.doesNotMatch(preload, /toggleMaximize|getWindowState|onWindowState|minimizeAgent|hideAgent\s*:/);
  assert.match(preload, /hideAgentForTakeover:\s*\(\)\s*=>\s*send\('agent:hide-for-takeover'\)/);
});

test('custom title bar leaves room for native controls and keeps the hamburger clickable', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  assert.match(css, /\.chat-header\s*\{[^}]*-webkit-app-region:\s*drag/s);
  assert.match(css, /\.chat-header button\s*\{[^}]*-webkit-app-region:\s*no-drag/s);
  assert.match(css, /padding-right:\s*144px/);
});
