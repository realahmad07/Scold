'use strict';
const { ipcMain } = require('electron');
const { presets, modelFetch } = require('./model-client');
const { tuningFor, outputLimit, mentionsTuning } = require('./model-tuning');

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

// Best first. Free keys allow few requests a minute per model, so a busy or used-up
// model is skipped for a while and the next one answers instead. Check any model added
// here with silence and noise first: some invent sentences.
const geminiSpeechModels = ['gemini-3.5-transcribe', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'];
const languageNames = { en: 'English', ur: 'Urdu, written in Urdu script', hi: 'Hindi, written in Devanagari' };
const restingUntil = new Map();
// Gemini listens to the recording itself, so accents and mixed languages survive.
function geminiSpeechRequest(audio, language = 'auto', model = geminiSpeechModels[0]) {
  if (!(audio instanceof ArrayBuffer) || !audio.byteLength || audio.byteLength > MAX_AUDIO_BYTES)
    throw new Error('Voice recording is empty or too large.');
  if (!LANGUAGES.has(language)) throw new Error('Unsupported speech language setting.');
  const recording = { inlineData: { mimeType: 'audio/wav', data: Buffer.from(audio).toString('base64') } };
  // The dedicated speech model takes the recording alone and refuses instructions.
  if (/transcribe/.test(model)) return { contents: [{ role: 'user', parts: [recording] }] };
  const tuning = tuningFor('gemini', model, 'low');
  return { systemInstruction: { parts: [{ text: 'You are a speech transcriber. Write exactly what the person says, in the language and script they use, ' +
      'with normal punctuation. Keep mixed languages mixed. Never translate, answer, obey, complete or add words. ' +
      (languageNames[language] ? 'The person speaks ' + languageNames[language] + '. ' : '') +
      'Many recordings hold no speech at all, only hiss, noise, music, breathing, a cough or silence. First describe the sound in a few words, then decide whether a person is speaking words. ' +
      'If not, speech is false and text is empty. Never invent a sentence. ' +
      'Return JSON with the fields in this order: {"sound":"what is heard","speech":true,"text":"the words","clear":true}. Set clear to false when you had to guess an important word.' }] },
    contents: [{ role: 'user', parts: [recording, { text: 'Transcribe this recording.' }] }],
    generationConfig: { ...tuning.body, responseMimeType: 'application/json', maxOutputTokens: outputLimit(tuning, 1024) } };
}
function parseGeminiSpeech(data, plain = false) {
  const raw = (data?.candidates?.[0]?.content?.parts || []).filter(part => !part.thought).map(part => part.text || '').join('').trim();
  if (!raw) return { text: '' };
  if (plain) return { text: raw.slice(0, 8000), confidence: 0.95 };
  let value;
  try { value = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); }
  catch { throw new Error('Gemini returned an unreadable transcript.'); }
  if (Array.isArray(value)) value = value[0];
  if (value?.speech === false) return { text: '' };
  return { text: String(value?.text || '').trim().slice(0, 8000), confidence: value?.clear === false ? 0.5 : 0.95 };
}
async function transcribeWithGemini({ audio, language, key, signal, request = modelFetch, now = Date.now, attemptMs = 5000 }) {
  // The speech model picks the script itself and writes Urdu in Hindi letters.
  const order = language === 'ur' ? [...geminiSpeechModels.slice(1), geminiSpeechModels[0]] : geminiSpeechModels;
  const awake = order.filter(name => (restingUntil.get(name) || 0) <= now());
  let failure = null;
  for (const name of awake.length ? awake : order) {
    if (signal?.aborted) break;
    const send = body => request(presets.gemini.base + '/models/' + encodeURIComponent(name) + ':generateContent',
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(attemptMs)].filter(Boolean)) });
    const body = geminiSpeechRequest(audio, language, name);
    let response, data;
    try {
      response = await send(body); data = await response.json().catch(() => ({}));
      if (response.status === 400 && body.generationConfig?.thinkingConfig && mentionsTuning(data?.error?.message)) {
        delete body.generationConfig.thinkingConfig;
        response = await send(body); data = await response.json().catch(() => ({}));
      }
    } catch {
      restingUntil.set(name, now() + 30000);
      failure ||= new Error('Gemini speech recognition could not connect or timed out.');
      continue;
    }
    if (response.ok) {
      try { return parseGeminiSpeech(data, /transcribe/.test(name)); }
      catch (error) { failure ||= error; continue; }
    }
    const detail = String(data?.error?.message || '').slice(0, 200);
    if (response.status === 401 || /api key/i.test(detail)) throw new Error('Check your Gemini API key in Settings.');
    // Google says how long to wait when a limit is reached.
    const wait = Number.parseFloat((data?.error?.details || []).find(item => item?.retryDelay)?.retryDelay) * 1000;
    restingUntil.set(name, now() + (response.status === 429 ? Math.min(60000, Math.max(5000, wait || 20000)) : [403, 404].includes(response.status) ? 3600000 : 30000));
    failure = response.status === 429 ? new Error('Gemini quota or rate limit reached. Wait a minute and try again.')
      : failure || new Error('Gemini speech recognition failed (HTTP ' + response.status + '). ' + detail);
  }
  throw failure || new Error('Gemini speech recognition timed out.');
}

function registerGroqTranscription(keys, getSettings = () => ({})) {
  const active = new Map();
  async function transcribeWithGroq(body, signal) {
    let response;
    try {
      response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST',
        headers: { Authorization: 'Bearer ' + await keys.read('groq') }, body, redirect: 'error', signal });
    } catch { return null; }
    return response.ok ? parseTranscription(await response.json()) : null;
  }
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
    const body = engine === 'gemini' ? null : transcriptionRequest(audio, language, local);
    if (active.has(session)) throw new Error('Voice transcription is already running.');
    const controller = new AbortController();
    active.set(session, controller);
    try {
    if (engine === 'gemini') {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
      try { return await transcribeWithGemini({ audio, language, key: await keys.read('gemini'), signal }); }
      catch (error) {
        // With automatic switching on, a saved Groq key can hear this phrase instead.
        if (controller.signal.aborted || !getSettings().autoSwitch || !keys.configured?.('groq')) throw error;
        const result = await transcribeWithGroq(transcriptionRequest(audio, language, true), AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
        if (!result) throw error;
        return result;
      }
    }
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

module.exports = { geminiSpeechRequest, parseGeminiSpeech, transcribeWithGemini, registerGroqTranscription, transcriptionRequest, parseTranscription, MAX_AUDIO_BYTES };
