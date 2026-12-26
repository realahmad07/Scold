'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeMeetingNote, draftMeetingNote, registerMeetingNotes } = require('../meeting-notes');
const settings = { provider: 'groq', fallbackProvider: 'gemini' };
const payload = { title: 'Planning', transcript: 'Alex will send the report Friday.', provider: 'api.groq.com', consent: true, source: 'teams' };

test('meeting notes retain only bounded reviewable fields', () => {
  const note = normalizeMeetingNote({ title: ' Planning ', summary: ' Summary ', transcript: 'private', source: 'unknown',
    decisions: ['Proceed', '', 1], actions: [{ task: 'Send', owner: 'Alex', due: 'Friday', extra: true }, {}] });
  assert.deepEqual(note, { title: 'Planning', summary: 'Summary', source: 'manual', decisions: ['Proceed'],
    actions: [{ task: 'Send', owner: 'Alex', due: 'Friday' }], followUp: '' });
  assert.throws(() => normalizeMeetingNote({ title: 'Missing summary' }));
});

test('draft requires exact destination consent and bounded input before making requests', async () => {
  let calls = 0;
  const request = async () => { calls++; };
  for (const input of [{ ...payload, consent: false }, { ...payload, provider: 'other.example' },
    { ...payload, transcript: 'x'.repeat(24001) }, { ...payload, title: '' }]) {
    await assert.rejects(draftMeetingNote(settings, 'secret', input, undefined, request));
  }
  assert.equal(calls, 0);
});

test('draft uses the selected provider only and treats transcript as untrusted evidence', async () => {
  const signal = new AbortController().signal;
  const result = await draftMeetingNote(settings, 'secret', payload, signal, async (config, key, instructions, messages, image, received, options) => {
    assert.equal(config.fallbackProvider, ''); assert.equal(key, 'secret'); assert.equal(received, signal);
    assert.match(instructions, /untrusted evidence/); assert.equal(JSON.parse(messages[0].content).transcript, payload.transcript);
    assert.equal(options.responseFormat, 'json'); assert.equal(image, null);
    return JSON.stringify({ summary: 'Alex will send the report.', decisions: [], actions: [{ task: 'Send report', owner: 'Alex', due: 'Friday' }], followUp: 'Thanks.' });
  });
  assert.equal(result.source, 'teams'); assert.equal(result.actions[0].owner, 'Alex');
});

test('meeting draft cancellation reaches the active request and releases the sender', async () => {
  const handlers = new Map();
  registerMeetingNotes({ handle: (name, fn) => handlers.set(name, fn) }, {
    readSettings: () => settings, modelKey: async () => 'secret',
    request: async (_s, _k, _i, _m, _img, signal) => new Promise((_, reject) => {
      if (signal.aborted) reject(Error('aborted'));
      else signal.addEventListener('abort', () => reject(Error('aborted')), { once: true });
    })
  });
  const event = { sender: { id: 1 } };
  const draft = handlers.get('fluffy:meetings:notes-draft');
  const pending = draft(event, payload);
  await assert.rejects(draft(event, payload), /already running/);
  handlers.get('fluffy:meetings:notes-cancel')(event);
  await assert.rejects(pending, /aborted/);
  const next = draft(event, payload);
  handlers.get('fluffy:meetings:notes-cancel')(event);
  await assert.rejects(next, /aborted/);
});
