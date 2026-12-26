'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('uncertain recognition requires review while confident speech remains hands-free', () => {
  const context = vm.createContext({});
  vm.runInContext(read('agent-voice.js'), context);
  assert.equal(context.uncertainVoice({ confidence: 0.48 }), true);
  assert.equal(context.uncertainVoice({ confidence: 0.72 }), false);
  assert.equal(context.uncertainVoice({ confidence: 0 }), true);
  assert.equal(context.uncertainVoice({}), false);
});

test('Act and report does not create review or content-sharing prompts', async () => {
  const source = read('agent-tools.js');
  const choose = source.match(/function chooseRunAction\([\s\S]*?\n\}/)[0];
  const review = source.match(/async function reviewObservation\([\s\S]*?\n\}/)[0];
  const context = vm.createContext({ Promise, document: { createElement() { throw Error('Unexpected prompt'); } } });
  vm.runInContext(choose + '\n' + review, context);
  assert.equal(await context.chooseRunAction(null, 'Continue', { mode: 'act', stopped: false }), true);
  assert.equal(await context.reviewObservation(null, 'content', 'provider', { mode: 'act', stopped: false }), true);
  assert.equal(await context.chooseRunAction(null, 'Continue', { mode: 'act', stopped: true }), false);
  assert.equal(await context.reviewObservation(null, '', '', { mode: 'act', stopped: true }), false);
});

test('voice falls back to Windows output when Chromium has no local voice and can stop', async () => {
  const spoken = []; let stopped = 0, finish;
  const context = vm.createContext({
    window: { speechSynthesis: { getVoices: () => [], cancel() {} }, fluffy: {
      speakText: text => { spoken.push(text); return new Promise(resolve => { finish = resolve; }); },
      stopSpeech: async () => { stopped++; }
    } },
    navigator: { language: 'en-US' }, toast: message => { throw Error(message); }
  });
  vm.runInContext(read('agent-voice.js'), context);
  vm.runInContext("speakAgentReply('Hello from Scold', true)", context);
  assert.deepEqual(spoken, ['Hello from Scold']);
  assert.equal(vm.runInContext('nativeSpeaking', context), true);
  vm.runInContext('stopNativeSpeech()', context);
  assert.equal(stopped, 1);
  assert.equal(vm.runInContext('nativeSpeaking', context), false);
  finish(false); await Promise.resolve();
});
