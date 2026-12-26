'use strict';
const { ipcMain } = require('electron');

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const LANGUAGES = new Set(['auto', 'en', 'ur', 'hi']);

// A Whisper server on this computer. Other hosts, proxies' redirects and keys are refused.
function localWhisperUrl(value = process.env.SCOLD_WHISPER_URL || 'http://127.0.0.1:8178/v1/audio/transcriptions') {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) || url.username) throw new Error('Local Whisper must run on this computer (127.0.0.1).');
  return url.href;
}
function transcriptionRequest(audio, language = 'auto', local = false) {
  if (!(audio instanceof ArrayBuffer) || !audio.byteLength || audio.byteLength > MAX_AUDIO_BYTES)
    throw new Error('Voice recording is empty or too large.');
  if (!LANGUAGES.has(language)) throw new Error('Unsupported speech language setting.');
  const form = new FormData();
  form.append('file', local ? new Blob([audio], { type: 'audio/wav' }) : new Blob([audio], { type: 'audio/webm' }), local ? 'speech.wav' : 'speech.webm');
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
  ipcMain.handle('fluffy:voice:transcribe', async (event, audio, language, id, engine) => {
    const local = engine === 'whisper-local';
    const session = sessionKey(event, id);
    const body = transcriptionRequest(audio, language, local);
    if (active.has(session)) throw new Error('Voice transcription is already running.');
    const controller = new AbortController();
    active.set(session, controller);
    try {
    const key = local ? '' : await keys.read('groq');
    const name = local ? 'Local Whisper' : 'Groq';
    let response;
    try {
      response = await fetch(local ? localWhisperUrl() : 'https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST', headers: local ? {} : { Authorization: 'Bearer ' + key }, body, redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])
      });
    } catch { throw new Error(local ? 'No Whisper server answered on this computer. Start whisper-server on port 8178, or choose another speech engine.' : 'Groq transcription could not connect or timed out.'); }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('Check your Groq API key in Settings.');
      if (response.status === 429) throw new Error('Groq voice quota or rate limit reached. Try again later.');
      throw new Error(name + ' transcription failed (HTTP ' + response.status + ').');
    }
    return parseTranscription(await response.json());
    } finally { active.delete(session); }
  });
}

module.exports = { registerGroqTranscription, transcriptionRequest, parseTranscription, MAX_AUDIO_BYTES };
