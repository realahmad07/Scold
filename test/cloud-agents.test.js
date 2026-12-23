'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function cloudRuntime(overrides = {}) {
  const props = {};
  const batches = [];
  const calls = { sent: [], searched: [] };
  const triggers = [];
  const book = makeBook();
  const defaults = {
    console,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => props[key] || null,
      setProperty: (key, value) => { props[key] = value; }
    }) },
    SpreadsheetApp: {
      create: () => book,
      openById: () => book,
      flush: () => {}
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: trigger => { const i = triggers.indexOf(trigger); if (i >= 0) triggers.splice(i, 1); },
      newTrigger: handler => {
        const pending = { handler, getHandlerFunction: () => handler };
        const builder = {
          timeBased: () => builder,
          everyMinutes: minutes => { pending.minutes = minutes; return builder; },
          forSpreadsheet: () => builder,
          onEdit: () => builder,
          create: () => { triggers.push(pending); return pending; }
        };
        return builder;
      }
    },
    UrlFetchApp: { fetchAll: requests => {
      batches.push(requests);
      return requests.map(() => response('{"type":"done","result":"worker result"}'));
    } },
    GmailApp: {
      search: query => { calls.searched.push(query); return []; },
      sendEmail: (to, subject, body, options) => calls.sent.push({ to, subject, body, options }),
      createDraft: () => ({ getId: () => 'draft-id' })
    },
    CalendarApp: {},
    Utilities: { getUuid: () => '12345678-1234-1234-1234-123456789abc' }
  };
  const context = Object.assign(defaults, overrides);
  const files = ['Setup.gs', 'Connectors.gs', 'Models.gs', 'Runner.gs'];
  const source = files.map(file => fs.readFileSync(path.join(__dirname, '..', 'cloud', 'apps-script', file), 'utf8')).join('\n');
  vm.createContext(context);
  vm.runInContext(source, context, { timeout: 1000, filename: 'cloud-apps-script.js' });
  return { context, props, batches, calls, triggers, book };
}

function response(content) {
  return {
    getResponseCode: () => 200,
    getContentText: () => JSON.stringify({ choices: [{ message: { content } }] })
  };
}

function makeBook() {
  const sheets = {};
  const first = makeSheet('Sheet1');
  sheets.Sheet1 = first;
  return {
    getSheets: () => Object.keys(sheets).map(key => sheets[key]),
    getSheetByName: name => sheets[name] || null,
    insertSheet: name => { const sheet = makeSheet(name); sheets[name] = sheet; return sheet; },
    setSpreadsheetTimeZone: () => {},
    getId: () => 'test-sheet',
    getUrl: () => 'https://docs.google.com/spreadsheets/d/test-sheet'
  };
}

function makeSheet(initialName) {
  return {
    name: initialName,
    lastRow: 0,
    getName() { return this.name; },
    setName(name) { this.name = name; return this; },
    getLastRow() { return this.lastRow; },
    getMaxRows() { return 1000; },
    setFrozenRows() {},
    hideSheet() {},
    getRange() { return { setNumberFormat() {}, setValues: values => { this.lastRow = Math.max(this.lastRow, values.length); } }; }
  };
}

test('cloud Apps Script files parse and install one-minute scheduled polling', () => {
  const { context, triggers } = cloudRuntime();
  context.setupScoldCloud();
  assert.equal(triggers.filter(trigger => trigger.handler === 'scoldTick').length, 1);
  assert.equal(triggers.find(trigger => trigger.handler === 'scoldTick').minutes, 1);
  assert.equal(triggers.filter(trigger => trigger.handler === 'scoldOnEdit').length, 1);
  context.setupScoldCloud();
  assert.equal(triggers.filter(trigger => trigger.handler === 'scoldTick').length, 1);
});

test('cloud intervals and calendar dates are validated', () => {
  const { context } = cloudRuntime();
  assert.equal(context.scoldInterval('every 15m'), 15 * 60 * 1000);
  assert.equal(context.scoldInterval('weekly'), 7 * 24 * 60 * 60 * 1000);
  assert.throws(() => context.scoldInterval('every 2 seconds'), /Repeat must be/);
  assert.equal(context.scoldDate('2028-02-29T12:30:00Z', 'Start').toISOString(), '2028-02-29T12:30:00.000Z');
  assert.throws(() => context.scoldDate('2027-02-29T09:00:00Z', 'Start'), /invalid/);
  assert.throws(() => context.scoldDate('2027-01-02T09:00:00', 'Start'), /timezone/);
});

test('a Gmail send is staged and does not run until approval', () => {
  const { context, calls } = cloudRuntime();
  context.scoldDecide = () => ({ type: 'tool', tool: 'gmail.send', args: { to: 'student@example.test', subject: 'Note', body: 'Draft text' } });
  const task = { id: 'S-123456789abc', goal: 'Send a note', repeat: 'once', interval: 0, nextDue: Date.now(), readPolicy: 'review', status: 'ready', active: true, run: 1, directions: [], notes: [], pending: null, rounds: 0 };
  const store = { tasks: { [task.id]: task }, save() {} };
  context.scoldAdvance({}, store, task);
  assert.equal(task.status, 'awaiting_approval');
  assert.equal(calls.sent.length, 0);
  task.status = 'approved';
  context.scoldExecuteApproved({}, store, task);
  assert.equal(calls.sent.length, 1);
  assert.equal(calls.sent[0].to, 'student@example.test');
});

test('parallel worker requests are batched in one UrlFetch round', () => {
  const { context, batches, props } = cloudRuntime();
  props.MODEL_API_KEY = 'test-key';
  const task = {
    goal: 'Compare sources', directions: [], notes: [], readPolicy: 'review',
    parallel: { workers: [
      { goal: 'Source A', status: 'ready', rounds: 0, notes: [] },
      { goal: 'Source B', status: 'ready', rounds: 0, notes: [] },
      { goal: 'Source C', status: 'ready', rounds: 0, notes: [] }
    ] }
  };
  context.scoldAdvanceParallel(task);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 3);
  assert.equal(task.parallel.workers.every(worker => worker.status === 'done'), true);
  context.scoldAdvanceParallel(task);
  assert.equal(task.parallel, null);
});

test('cloud model requests reject non-HTTPS endpoints and missing keys', () => {
  const { context, props } = cloudRuntime();
  props.MODEL_API_KEY = 'test-key';
  assert.equal(context.scoldModelRequest('system', 'prompt').url, 'https://api.openai.com/v1/chat/completions');
  props.MODEL_BASE = 'http://localhost:1234/v1';
  assert.throws(() => context.scoldModelRequest('system', 'prompt'), /HTTPS/);
  delete props.MODEL_BASE;
  delete props.MODEL_API_KEY;
  assert.throws(() => context.scoldModelRequest('system', 'prompt'), /MODEL_API_KEY/);
});
