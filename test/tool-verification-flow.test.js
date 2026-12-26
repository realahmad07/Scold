'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'agent-tools.js'), 'utf8');
const runTask = source.match(/async function runAgentTask\([\s\S]*?\n\}/)[0];

function element() {
  return {
    dataset: {}, children: [], textContent: '',
    classList: { add() {}, remove() {} },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; }, remove() {}
  };
}

test('a tool completion claim is checked and an unsupported claim is retried', async () => {
  const checks = [], spoken = [];
  let plans = 0;
  const context = vm.createContext({
    window: { crypto: { randomUUID: () => 'test' }, fluffy: {
      planTask: async () => ({ output: ++plans === 1
        ? { route: 'tools', reply: 'Opening', steps: [{ tool: 'open_app', args: { name: 'notepad' } }], continue: false }
        : { route: 'tools', reply: 'Notepad opened', steps: [], continue: false } }),
      openApp: async () => ({ opened: 'Notepad' }),
      verifyTask: async payload => {
        checks.push(payload);
        return checks.length === 1 ? { complete: false, evidence: 'No window observed', missing: ['Open Notepad'] }
          : { complete: true, evidence: 'Notepad opened', missing: [] };
      }
    } },
    document: { createElement: element, createTextNode: text => ({ textContent: text }) },
    ScoldTaskStateMachine: require('../task-state-machine'),
    activeAgentRun: null, reconcileEarlySteps: async () => {}, MAX_TASK_ROUNDS: 24, isLocalOfficeCommand: () => false,
    parseAgentPlan: x => x, describeAgentStep: step => step.tool,
    setAgentMood() {}, setMoodForTool() {}, saveAgentTaskCheckpoint() {},
    clearAgentTaskCheckpoint() {}, persistAgentThread() {}, stopAgentRun() {},
    summarizeBrowserResult: () => '', speakAgentReply: text => spoken.push(text),
    $: () => ({ value: 'tools' })
  });
  vm.runInContext(runTask, context);
  await vm.runInContext("runAgentTask('Open Notepad', [], answer, 'act')", Object.assign(context, { answer: element() }));
  assert.equal(checks.length, 2);
  assert.equal(checks[0].goal, 'Open Notepad');
  assert.match(checks[0].observations[0], /Notepad/);
  assert.match(checks[1].observations.at(-1), /INDEPENDENT CHECK/);
  assert.deepEqual(spoken, ['Notepad opened']);
});
