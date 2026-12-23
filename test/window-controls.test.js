'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createChrome() {
  const calls = { expanded: [], minimized: 0, hidden: 0 };
  const classes = new Set(['sidebar-collapsed']);
  const elements = new Map();
  const sidebarAttributes = {};

  function element(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, {
        title: '', textContent: '', onclick: null, inert: false, listeners: {},
        classList: {
          toggle: (name, active) => active ? classes.add(name) : classes.delete(name),
          contains: name => classes.has(name)
        },
        setAttribute: (name, value) => { if (selector === '#sidebar') sidebarAttributes[name] = value; },
        addEventListener: (name, listener) => { elements.get(selector).listeners[name] = listener; }
      });
    }
    return elements.get(selector);
  }

  const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const stateSource = source.match(/function setSidebarOpen\(open\) \{[\s\S]*?\n\}/)?.[0];
  const initSource = source.match(/function initializeChatChrome\(\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(stateSource && initSource, 'chat controls are defined');
  const context = {
    expanded: false, activeAgentRun: null, activeScreenTask: null,
    $: selector => selector === '.suggestion-card' ? [] : element(selector),
    $$: () => [], toast: () => {}, autoSizeComposer: () => {},
    setSidebarOpen: undefined,
    window: {
      addEventListener: () => {},
      fluffy: {
        setExpanded: async value => { calls.expanded.push(value); },
        minimizeAgent: async () => { calls.minimized++; },
        hideAgent: async () => { calls.hidden++; }
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(`${stateSource}\n${initSource}`, context);
  context.initializeChatChrome();
  return { calls, classes, element, sidebarAttributes };
}

test('menu, expand, minimize, and close controls run their actions', async () => {
  const ui = createChrome();

  ui.element('#sidebar-toggle').listeners.click();
  assert.equal(ui.classes.has('sidebar-collapsed'), false);
  assert.equal(ui.element('#sidebar-toggle').title, 'Close workspace menu');

  await ui.element('#expand').onclick();
  assert.deepEqual(ui.calls.expanded, [true]);
  assert.equal(ui.element('#expand').title, 'Compact chat');

  await ui.element('#window-minimize').onclick();
  await ui.element('#window-hide').onclick();
  assert.equal(ui.calls.minimized, 1);
  assert.equal(ui.calls.hidden, 1);
});
