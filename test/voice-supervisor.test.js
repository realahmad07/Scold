'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createVoiceSupervisor } = require('../voice-supervisor');

function fixture() {
  let time = 0, sequence = 0;
  const children = [], events = [], timers = new Map();
  const voice = createVoiceSupervisor({ now: () => time,
    schedule(fn, delay) { const id = ++sequence; timers.set(id, { fn, delay }); return id; },
    cancel: id => timers.delete(id), send: (_owner, event) => events.push(event),
    spawnVoice() {
      const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
      child.stderr = { resume() {} }; child.kill = () => { child.killed = true; };
      child.emitLine = value => child.stdout.emit('data', JSON.stringify(value) + '\n');
      children.push(child); return child;
    }
  });
  function next() {
    const [id, timer] = timers.entries().next().value;
    timers.delete(id); time += timer.delay; timer.fn(); return timer.delay;
  }
  return { voice, children, events, timers, next, advance: ms => { time += ms; } };
}

test('continuous voice retries with the same session and stops after bounded failures', () => {
  const f = fixture(); f.voice.start({ id: 'v', language: 'en-US', continuous: true });
  for (const delay of [500, 1500, 4000]) {
    f.children.at(-1).emitLine({ type: 'error', message: 'Device unavailable' });
    f.children.at(-1).emit('close', 1);
    assert.equal(f.events.at(-1).type, 'recovering'); assert.equal(f.next(), delay);
  }
  f.children.at(-1).emit('close', 1);
  assert.equal(f.events.at(-1).type, 'error');
  assert.ok(f.events.every(event => event.id === 'v'));
  assert.equal(f.timers.size, 0);
});

test('stop cancels recovery, fatal language errors do not retry, and dictation ends normally', () => {
  const f = fixture(); f.voice.start({ id: 'v', continuous: true });
  f.children[0].emit('close', 1); f.voice.stop('other'); assert.equal(f.timers.size, 1);
  f.voice.stop('v'); assert.equal(f.timers.size, 0); assert.equal(f.events.at(-1).type, 'ended');
  f.voice.start({ id: 'fatal', continuous: true });
  f.children.at(-1).emitLine({ type: 'fatal', message: 'No language installed' });
  f.children.at(-1).emit('close', 1); assert.equal(f.events.at(-1).message, 'No language installed');
  f.voice.start({ id: 'dictation' }); f.children.at(-1).emit('close', 0);
  assert.equal(f.events.at(-1).type, 'ended'); assert.equal(f.timers.size, 0);
});

test('stable listening resets the retry budget and stale children cannot emit transcripts', () => {
  const f = fixture(); f.voice.start({ id: 'v', continuous: true });
  const old = f.children[0]; old.emit('close', 1); f.next();
  f.children[1].emitLine({ type: 'ready' }); f.advance(60000);
  old.emitLine({ type: 'final', text: 'stale' });
  f.children[1].emit('close', 1);
  assert.equal(f.events.at(-1).attempt, 1); assert.equal(f.next(), 500);
  assert.equal(f.events.some(event => event.text === 'stale'), false);
  f.voice.stop('v'); assert.equal(f.children.at(-1).killed, true);
});

test('spawn exceptions recover without crashing the supervisor', () => {
  const events = [], timers = [];
  const voice = createVoiceSupervisor({ spawnVoice() { throw Error('missing helper'); },
    send: (_, event) => events.push(event), schedule: fn => { timers.push(fn); return fn; }, cancel() {} });
  voice.start({ id: 'v', continuous: true });
  while (timers.length) timers.shift()();
  assert.equal(events.at(-1).type, 'error');
});
