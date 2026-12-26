'use strict';
const { ipcMain } = require('electron');

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const LANGUAGES = new Set(['auto', 'en', 'ur', 'hi']);

function transcriptionRequest(audio, language = 'auto') {
  if (!(audio instanceof ArrayBuffer) || !audio.byteLength || audio.byteLength > MAX_AUDIO_BYTES)
    throw new Error('Voice recording is empty or too large.');
  if (!LANGUAGES.has(language)) throw new Error('Unsupported speech language setting.');
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/webm' }), 'speech.webm');
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'verbose_json');
  if (language !== 'auto') form.append('language', language);
  return form;
}

function parseTranscription(data) {
  const segments = Array.isArray(data?.segments) ? data.segments : [];
  const silent = segments.length > 0 && segments.every(segment => Number.isFinite(segment?.no_speech_prob) && segment.no_speech_prob > 0.8);
  const text = silent ? '' : String(data?.text || '').trim().slice(0, 8000);
  const scores = segments
    .map(segment => segment?.avg_logprob).filter(Number.isFinite);
  // Whisper log probabilities are only a heuristic, not calibrated confidence.
  const confidence = scores.length ? Math.max(0, Math.min(1, Math.exp(scores.reduce((a, b) => a + b, 0) / scores.length))) : undefined;
  return { text, confidence };
}

function registerGroqTranscription(keys) {
  const active = new Map();
  const sessionKey = (event, id) => {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,120}$/.test(id)) throw new Error('Invalid voice session.');
    return event.sender.id + ':' + id;
  };
  ipcMain.handle('fluffy:voice:cancel-transcription', (event, id) => {
    const key = sessionKey(event, id);
    active.get(key)?.abort();
    return true;
  });
  ipcMain.handle('fluffy:voice:transcribe', async (event, audio, language, id) => {
    const session = sessionKey(event, id);
    const body = transcriptionRequest(audio, language);
    if (active.has(session)) throw new Error('Voice transcription is already running.');
    const controller = new AbortController();
    active.set(session, controller);
    try {
    const key = await keys.read('groq');
    let response;
    try {
      response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key }, body,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])
      });
    } catch { throw new Error('Groq transcription could not connect or timed out.'); }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('Check your Groq API key in Settings.');
      if (response.status === 429) throw new Error('Groq voice quota or rate limit reached. Try again later.');
      throw new Error('Groq transcription failed (HTTP ' + response.status + ').');
    }
    return parseTranscription(await response.json());
    } finally { active.delete(session); }
  });
}

module.exports = { registerGroqTranscription, transcriptionRequest, parseTranscription, MAX_AUDIO_BYTES };
