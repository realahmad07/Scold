'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { transcriptionRequest, parseTranscription, MAX_AUDIO_BYTES } = require('../groq-transcription');

test('multilingual transcription uses original language and automatic detection for mixed speech', () => {
  const audio = new Uint8Array([1, 2, 3]).buffer;
  const auto = transcriptionRequest(audio, 'auto');
  assert.equal(auto.get('model'), 'whisper-large-v3');
  assert.equal(auto.get('language'), null);
  assert.equal(auto.get('response_format'), 'verbose_json');
  assert.equal(auto.get('file').type, 'audio/webm');
  for (const language of ['en', 'ur', 'hi']) assert.equal(transcriptionRequest(audio, language).get('language'), language);
});

test('rejects invalid or oversized audio and unsupported language hints', () => {
  assert.throws(() => transcriptionRequest(new ArrayBuffer(0)));
  assert.throws(() => transcriptionRequest(new ArrayBuffer(MAX_AUDIO_BYTES + 1)));
  assert.throws(() => transcriptionRequest(new ArrayBuffer(1), 'unknown'));
});

test('transcriptions preserve Unicode and suppress likely silence', () => {
  const text = 'Hello، آپ کیسے ہیں? आप कैसे हैं?';
  assert.equal(parseTranscription({ text, segments: [{ avg_logprob: -0.2, no_speech_prob: 0.1 }] }).text, text);
  assert.equal(parseTranscription({ text, segments: [{ avg_logprob: -1, no_speech_prob: 0.95 }] }).text, '');
  assert.equal(parseTranscription({ text, segments: [{ avg_logprob: -1 }] }).confidence < 0.72, true);
});

test('Gemini hears the recording itself and falls back when a model or control is refused', async () => {
  const { transcribeWithGemini, parseGeminiSpeech } = require('../groq-transcription');
  const calls = [], reply = (status, data) => ({ ok: status === 200, status, json: async () => data });
  const said = text => reply(200, { candidates: [{ content: { parts: [{ text }] } }] });
  const quota = reply(429, { error: { message: 'quota', details: [{ retryDelay: '30s' }] } });
  let answers = [said('Open the calculator.')], clock = 1000;
  const request = async (url, options) => { calls.push({ model: url.match(/models\/([^:]+)/)[1], url, headers: options.headers, body: JSON.parse(options.body) }); const next = answers.shift(); if (next instanceof Error) throw next; return next; };
  assert.equal(typeof require('../model-client').modelFetch, 'function', 'the real request function must be available');
  const audio = new Uint8Array([1, 2, 3]).buffer, hear = (language = 'auto') => transcribeWithGemini({ audio, language, key: 'fixture', request, now: () => clock });
  assert.equal((await hear()).text, 'Open the calculator.');
  assert.deepEqual(calls[0].body, { contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: 'AQID' } }] }] });
  assert.equal(calls[0].headers['x-goog-api-key'], 'fixture'); assert.doesNotMatch(calls[0].url, /fixture/);
  // Out of quota, then refused control: the next model answers, and the used-up one rests.
  calls.length = 0; answers = [quota, reply(400, { error: { message: 'thinking level is not supported' } }), said('{"text":"نوٹ پیڈ open کرو","clear":true}'), said('{"text":"again"}'), said('back')];
  assert.deepEqual(await hear(), { text: 'نوٹ پیڈ open کرو', confidence: 0.95 });
  assert.ok(calls[1].body.generationConfig.thinkingConfig); assert.equal(calls[2].body.generationConfig.thinkingConfig, undefined);
  assert.doesNotMatch(JSON.stringify(calls[1].body), /Scold|assistant/, 'naming the assistant made the model invent commands from silence');
  await hear(); assert.equal(calls.at(-1).model, 'gemini-3.1-flash-lite');
  clock += 31000; assert.equal((await hear()).text, 'back'); assert.equal(calls.at(-1).model, 'gemini-3.5-transcribe');
  calls.length = 0; clock += 100000; answers = [new Error('slow'), reply(503, {}), said('{"text":"ok"}')];
  assert.equal((await hear()).text, 'ok'); assert.equal(calls.length, 3);
  clock += 100000; answers = [said('{"text":"کل"}')]; await hear('ur'); assert.equal(calls.at(-1).model, 'gemini-3.1-flash-lite');
  answers = [quota, quota, quota]; await assert.rejects(hear(), /rate limit reached/);
  await assert.rejects(transcribeWithGemini({ audio, language: 'en', key: 'x', request: async () => reply(400, { error: { message: 'API key not valid' } }) }), /Check your Gemini API key/);
  assert.deepEqual(parseGeminiSpeech({ candidates: [{ content: { parts: [{ text: '{"text":""}' }] } }] }).text, '');
  assert.equal(parseGeminiSpeech({ candidates: [{ content: { parts: [{ text: '{"speech":false,"text":"Hello there"}' }] } }] }).text, '');
  assert.ok(parseGeminiSpeech({ candidates: [{ content: { parts: [{ text: '{"text":"send it","clear":false}' }] } }] }).confidence < 0.72);
});

test('speech is found above steady room noise, including a quiet voice', () => {
  const { createSpeechDetector } = require('../voice-turns');
  const run = levels => { const detect = createSpeechDetector(); return levels.map(detect); };
  assert.equal(run(Array(60).fill(0.018)).slice(12).some(Boolean), false, 'a fan is not speech');
  assert.equal(run([...Array(20).fill(0.002), 0.012]).at(-1), true, 'a quiet voice in a quiet room');
  assert.equal(run([...Array(20).fill(0.012), 0.05]).at(-1), true, 'a voice over a fan');
});
