'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'voice-conversation.js'), 'utf8');

function harness() {
  let now = 0, id = 0;
  const timers = new Map(), calls = { stop: 0, screenStop: 0, sent: [], cancelled: [], analysis: [], checkpoints: [] };
  const status = { textContent: '', hidden: false, setAttribute() {} };
  const context = vm.createContext({
    setTimeout(fn, delay) { const n = ++id; timers.set(n, { fn, at: now + delay }); return n; },
    clearTimeout(n) { timers.delete(n); },
    document: { querySelector: () => status }, navigator: { language: 'en-US' },
    window: { speechSynthesis: { speaking: false, cancel() {} }, fluffy: {
      cancelAgentTask: id => calls.cancelled.push(id),
      cancelDesktopAnalysis: id => calls.analysis.push(id),
      stopVoice: async () => true, planTask: async () => ({ output: '{}' })
    } },
    isSubmittingTask: false, submissionCancelled: false, submittingPrompt: '',
    activeAgentRun: null, activeScreenTask: null,
    stopAgentRun() { calls.stop++; }, stopScreenTaskOnNavigation() { calls.screenStop++; },
    saveScreenTaskCheckpoint: task => calls.checkpoints.push(task),
    cancelScreenExecution() {},
    sendTask: text => calls.sent.push(text), toast() {},
    $$: () => [], $: () => ({ value: '' }), messageText: () => '',
    getActiveSpaceContext: () => ''
  });
  vm.runInContext(source, context);
  const run = code => vm.runInContext(code, context);
  run("conversationVoice = { id: 'voice', parts: [], previewId: '', preview: null }");
  function advance(ms) {
    const end = now + ms;
    while (true) {
      const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); now = next[1].at; next[1].fn();
    }
    now = end;
  }
  const receive = event => { context.event = event; run('receiveConversationVoice(event)'); };
  return { context, calls, status, run, advance, receive };
}

test('partial and foreign transcripts do not execute; final text waits for completion', () => {
  const h = harness();
  h.receive({ id: 'other', type: 'final', text: 'Open notes' });
  h.receive({ id: 'voice', type: 'partial', text: 'Open notes' });
  h.advance(800);
  assert.deepEqual(h.calls.sent, []);
  h.receive({ id: 'voice', type: 'final', text: 'Open notes' });
  h.advance(849);
  assert.deepEqual(h.calls.sent, []);
  h.advance(1);
  assert.deepEqual(h.calls.sent, ['Open notes']);
});

test('a final stop interrupts immediately and cancels pending speech work', () => {
  const h = harness();
  h.context.activeAgentRun = { prompt: 'Open notes' };
  h.receive({ id: 'voice', type: 'partial', text: 'stop' });
  assert.equal(h.calls.stop, 0);
  h.receive({ id: 'voice', type: 'final', text: 'Please stop.' });
  assert.equal(h.calls.stop, 1);
  assert.equal(h.calls.screenStop, 1);
  h.advance(2000);
  assert.deepEqual(h.calls.sent, []);
  assert.equal(h.run("isVoiceStopCommand('stop by the store')"), false);
});

test('stable speech interrupts playback while a matching speaker echo is ignored', () => {
  const h = harness();
  let cancelled = 0;
  h.context.window.speechSynthesis = { speaking: true, cancel() { cancelled++; } };
  h.run("trackSpokenText({ text: 'Opening the browser now' })");
  h.receive({ id: 'voice', type: 'partial', text: 'Opening the browser' });
  assert.equal(cancelled, 0);
  h.receive({ id: 'voice', type: 'partial', text: 'Use the other tab' });
  assert.equal(cancelled, 0);
  h.receive({ id: 'voice', type: 'partial', text: 'Use the other tab' });
  assert.equal(cancelled, 1);
  assert.deepEqual(h.calls.sent, []);
});

test('an old utterance ending cannot clear the current spoken text', () => {
  const h = harness();
  h.run("var first = { text: 'First' }; trackSpokenText(first); trackSpokenText({ text: 'Second' }); first.onend()");
  h.advance(600);
  assert.equal(h.run('spokenVoiceText'), 'second');
});

test('a redirect waits for the old task and keeps the original goal', () => {
  const h = harness();
  h.context.activeAgentRun = { prompt: 'Write a note' };
  assert.equal(h.run("routeVoiceDirection('Use a shorter title')"), true);
  assert.equal(h.calls.stop, 1);
  h.run('drainVoiceDirection()'); h.advance(0);
  assert.deepEqual(h.calls.sent, []);
  h.context.activeAgentRun = null;
  h.run('drainVoiceDirection()'); h.advance(0);
  assert.match(h.calls.sent[0], /Write a note\nNew direction: Use a shorter title/);
  assert.match(h.calls.sent[0], /Do not repeat completed actions/);
});

test('stop and redirect cancel a submission before its agent starts', () => {
  const h = harness();
  h.context.isSubmittingTask = true; h.context.submittingPrompt = 'Write a note';
  h.run("routeVoiceDirection('Use a table')");
  assert.equal(h.context.submissionCancelled, true);
  h.context.activeAgentRun = null; h.context.isSubmittingTask = false;
  h.run('drainVoiceDirection()'); h.advance(0);
  assert.match(h.calls.sent[0], /Write a note\nNew direction: Use a table/);
  h.context.isSubmittingTask = true; h.context.submissionCancelled = false;
  h.run("routeVoiceDirection('stop task')");
  assert.equal(h.context.submissionCancelled, true);
});

test('desktop redirects cancel analysis and preserve the new direction', () => {
  const h = harness();
  h.context.activeScreenTask = { busy: true, captureId: 'capture-1', pendingDirections: [] };
  h.run("routeVoiceDirection('Use the second tab')");
  assert.deepEqual(h.calls.analysis, ['capture-1']);
  assert.equal(h.context.activeScreenTask.pendingDirections[0], 'Use the second tab');
  assert.equal(h.calls.checkpoints.length, 1);
});

test('real stop handler cancels the active plan and saves a paused checkpoint', () => {
  const h = harness();
  const tools = fs.readFileSync(path.join(__dirname, '..', 'agent-tools.js'), 'utf8');
  const stop = tools.match(/function stopAgentRun\(\) \{[\s\S]*?\n\}/)[0];
  h.context.saveAgentTaskCheckpoint = (...args) => h.calls.checkpoints.push(args);
  h.context.activeAgentRun = { taskId: 'task-1', prompt: 'Write a note', currentStep: 'Planning' };
  vm.runInContext(stop, h.context);
  h.receive({ id: 'voice', type: 'final', text: 'Stop the task' });
  assert.equal(h.context.activeAgentRun.stopped, true);
  assert.deepEqual(h.calls.cancelled, ['task-1']);
  assert.equal(h.calls.checkpoints[0][1], 'paused');
});

test('a stop while waiting for submission context prevents planning', async () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const send = app.match(/async function sendTask\(text, voicePlan = null\) \{[\s\S]*?\n\}/)[0];
  let release, planned = false, stopped = false;
  const element = { textContent: '' };
  const context = vm.createContext({
    isSubmittingTask: false, submissionCancelled: false, submittingPrompt: '',
    activeAgentRun: null, activeScreenTask: null,
    $$: () => [], $: () => ({ value: 'act' }), recordActivity() {},
    addMessage: () => element, persistAgentThread() {}, setAgentMood() {},
    isLocalOfficeCommand: () => false,
    takeOfficeContext: () => new Promise(resolve => { release = resolve; }),
    runAgentTask: async () => { planned = true; }, drainVoiceDirection: () => { stopped = true; }
  });
  vm.runInContext(send, context);
  const pending = vm.runInContext("sendTask('Write a note')", context);
  context.submissionCancelled = true;
  release(null);
  assert.equal(await pending, false);
  assert.equal(planned, false);
  assert.equal(stopped, true);
  assert.match(element.textContent, /stopped before planning/);
});
