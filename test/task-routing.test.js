'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'task-routing.js'), 'utf8');
const context = { window: {} };
vm.createContext(context);
vm.runInContext(source, context);
const routing = context.window.ScoldTaskRouting;

test('greetings and acknowledgements never request desktop capture, even in screen mode', () => {
  for (const prompt of ['hi', 'Hello!', 'hey there', 'hello there', 'good morning', 'how are you?', 'thanks', 'okay']) {
    assert.equal(routing.routeTask(prompt, 'screen'), 'conversation', prompt);
  }
  assert.match(routing.conversationReply('hi'), /what would you like to work on/i);
});

test('a greeting prefix does not hide the actionable part of a request', () => {
  assert.equal(routing.routeTask('Hi, open Chrome and search YouTube for Karan Aujla Straight Up', 'screen'), 'tools');
});

test('browser, search and music requests use the browser/tool planner, not screen vision', () => {
  for (const prompt of [
    'Open Chrome and search YouTube for Karan Aujla Straight Up song',
    'Play the song Straight Up by Karan Aujla',
    'Search the web for Gemini API documentation'
  ]) assert.equal(routing.routeTask(prompt, 'screen'), 'tools', prompt);
});

test('explicit local screen interaction uses screen control only when selected', () => {
  assert.equal(routing.routeTask('Look at my screen and click the Save button', 'screen'), 'screen');
  assert.equal(routing.routeTask('Use my computer to switch between open windows', 'screen'), 'screen');
  assert.equal(routing.routeTask('Look at my screen and click Save', 'tools'), 'tools');
});

test('general questions and writing requests do not cause screen capture', () => {
  assert.equal(routing.routeTask('What is an API key?', 'screen'), 'tools');
  assert.equal(routing.routeTask('Write a short project introduction', 'screen'), 'tools');
});
