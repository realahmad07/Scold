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
