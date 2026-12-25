'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'agent-voice.js'), 'utf8');

function harness(active = true) {
  const synthesis = {
    queue: [], cancelled: 0,
    getVoices: () => [{ localService: true, lang: 'en-US' }],
    speak(utterance) { this.queue.push(utterance); },
    cancel() { this.cancelled++; this.queue = []; }
  };
  function SpeechSynthesisUtterance(text) { this.text = text; }
  const context = vm.createContext({
    window: { speechSynthesis: synthesis }, navigator: { language: 'en-US' },
    SpeechSynthesisUtterance, voiceConversationActive: () => active,
    trackSpokenText: utterance => { utterance.tracked = true; }
  });
  vm.runInContext(source, context);
  return { context, synthesis, run: code => vm.runInContext(code, context) };
}

test('voice conversation speaks complete streamed sentences without replaying them at finish', () => {
  const h = harness();
  assert.equal(h.run("streamAgentReply('task-1', 'The first sentence is ready to hear.')"), true);
  assert.deepEqual(h.synthesis.queue.map(item => item.text), ['The first sentence is ready to hear.']);
  h.run("streamAgentReply('task-1', 'The first sentence is ready to hear. The next thought is still arriving')");
  assert.equal(h.synthesis.queue.length, 1);
  h.run("streamAgentReply('task-1', 'The first sentence is ready to hear. The next thought is still arriving now.')");
  assert.deepEqual(h.synthesis.queue.map(item => item.text), [
    'The first sentence is ready to hear.', 'The next thought is still arriving now.'
  ]);
  assert.equal(h.run("finishStreamingAgentReply('task-1', 'The first sentence is ready to hear. The next thought is still arriving now.')"), true);
  assert.equal(h.synthesis.queue.length, 2);
});

test('finishing a streamed reply flushes the final unpunctuated words once', () => {
  const h = harness();
  h.run("streamAgentReply('task-2', 'The first sentence can be spoken early. A final useful thought')");
  assert.equal(h.synthesis.queue.length, 1);
  assert.equal(h.run("finishStreamingAgentReply('task-2', 'The first sentence can be spoken early. A final useful thought')"), true);
  assert.deepEqual(h.synthesis.queue.map(item => item.text), [
    'The first sentence can be spoken early.', 'A final useful thought'
  ]);
});

test('stopping a streamed reply clears queued speech', () => {
  const h = harness();
  h.run("streamAgentReply('task-3', 'A complete sentence that is ready now.')");
  const cancellationsBeforeStop = h.synthesis.cancelled;
  h.run("cancelStreamingAgentReply('task-3')");
  assert.equal(h.synthesis.cancelled, cancellationsBeforeStop + 1);
  assert.deepEqual(h.synthesis.queue, []);
  assert.equal(h.run('streamedReply'), null);
});

test('streamed speech stays off unless voice conversation or reply speech is enabled', () => {
  const h = harness(false);
  assert.equal(h.run("streamAgentReply('task-4', 'This should remain silent.')"), false);
  assert.deepEqual(h.synthesis.queue, []);
});

test('only streamed chat reply deltas reach voice output', () => {
  const tools = fs.readFileSync(path.join(__dirname, '..', 'agent-tools.js'), 'utf8');
  const registration = tools.slice(0, tools.indexOf('function runBrowserAction'));
  let receiveProgress;
  const spoken = [];
  const context = vm.createContext({
    window: { fluffy: { onAgentProgress: callback => { receiveProgress = callback; } } },
    streamAgentReply: (...args) => spoken.push(args)
  });
  vm.runInContext(registration, context);
  vm.runInContext("activeAgentRun = { taskId: 'voice-task', progressNode: { textContent: '' }, stopped: false }", context);
  receiveProgress({ taskId: 'other-task', kind: 'reply_delta', text: 'Wrong task.' });
  receiveProgress({ taskId: 'voice-task', text: 'Provider fallback status.' });
  receiveProgress({ taskId: 'voice-task', kind: 'reply_delta', text: 'A reply sentence.' });
  assert.deepEqual(spoken, [['voice-task', 'A reply sentence.']]);
});
