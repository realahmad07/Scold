'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function sidebarController() {
  const classes = new Set();
  const sidebarAttributes = {};
  const toggleAttributes = {};
  const agent = { classList: { toggle: (name, active) => active ? classes.add(name) : classes.delete(name), contains: name => classes.has(name) } };
  const sidebar = { inert: false, setAttribute: (name, value) => { sidebarAttributes[name] = value; } };
  const toggle = { title: '', setAttribute: (name, value) => { toggleAttributes[name] = value; } };
  const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const match = source.match(/function setSidebarOpen\(open\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'sidebar state controller exists');
  const context = { $: selector => ({ '.agent': agent, '#sidebar': sidebar, '#sidebar-toggle': toggle }[selector]) };
  vm.createContext(context);
  vm.runInContext(match[0], context);
  return { setSidebarOpen: context.setSidebarOpen, classes, sidebar, sidebarAttributes, toggle, toggleAttributes };
}

test('sidebar state opens and exposes the menu to keyboard and assistive technology', () => {
  const ui = sidebarController();
  ui.setSidebarOpen(true);
  assert.equal(ui.classes.has('sidebar-collapsed'), false);
  assert.equal(ui.sidebar.inert, false);
  assert.equal(ui.sidebarAttributes['aria-hidden'], 'false');
  assert.equal(ui.toggleAttributes['aria-expanded'], 'true');
  assert.equal(ui.toggleAttributes['aria-label'], 'Close workspace menu');
});

test('sidebar state closes and hides menu contents from focus', () => {
  const ui = sidebarController();
  ui.setSidebarOpen(true);
  ui.setSidebarOpen(false);
  assert.equal(ui.classes.has('sidebar-collapsed'), true);
  assert.equal(ui.sidebar.inert, true);
  assert.equal(ui.sidebarAttributes['aria-hidden'], 'true');
  assert.equal(ui.toggleAttributes['aria-expanded'], 'false');
  assert.equal(ui.toggle.title, 'Open workspace menu');
});
