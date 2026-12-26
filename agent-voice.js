let speakReplies = false;
let streamedReply = null;
let nativeSpeaking = false;
let nativeSpeechGeneration = 0;
let voiceReviewFinish = null;
function speechLanguage() {
  return document.querySelector('#voice-language')?.value || navigator.language || 'en-US';
}
function uncertainVoice(event) {
  return Number.isFinite(event?.confidence) && event.confidence < 0.72;
}
async function initializeSpeechLanguages() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const select = document.querySelector('#voice-language');
  if (!select || !window.fluffy?.voiceLanguages) return;
  const engine = document.querySelector('#voice-engine');
  let saved = '', savedEngine = 'windows', languages = [];
  try {
    saved = localStorage.getItem('scold-speech-language') || '';
    savedEngine = localStorage.getItem('scold-speech-engine') || 'windows';
  } catch {}
  if (engine && ['windows', 'gemini', 'groq', 'whisper-local', 'openai-live'].includes(savedEngine)) engine.value = savedEngine;
  // Windows speech exists only on Windows.
  if (engine && !/Windows/i.test(navigator.userAgent || 'Windows')) {
    engine.querySelector?.('option[value="windows"]')?.remove();
    if (engine.value === 'windows' || !engine.value) engine.value = 'groq';
  }
  function populate() {
    const online = engine && engine.value !== 'windows';
    select.replaceChildren();
    if (online) {
      for (const [label, value] of [['Automatic / mixed speech', 'auto'], ['English', 'en'], ['Urdu', 'ur'], ['Hindi', 'hi']])
        select.append(new Option(label, value));
      select.value = ['auto', 'en', 'ur', 'hi'].includes(saved) ? saved : 'auto';
    } else {
      select.append(new Option('Windows default', ''));
      const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }) : null;
      for (const language of languages) {
        const label = names ? names.of(language) : language;
        select.append(new Option(label + ' (' + language + ')', language));
      }
      if (languages.includes(saved)) select.value = saved;
    }
  }
  populate();
  engine?.addEventListener('change', () => {
    saved = '';
    try { localStorage.setItem('scold-speech-engine', engine.value); localStorage.removeItem('scold-speech-language'); } catch {}
    populate();
  });
  select.addEventListener('change', () => {
    saved = select.value;
    try { localStorage.setItem('scold-speech-language', saved); } catch {}
  });
  try {
    languages = await window.fluffy.voiceLanguages();
    if (!engine || engine.value === 'windows') populate();
  } catch { /* Keep the default available if Windows cannot list languages. */ }
}
function reviewVoiceTranscript(event) {
  voiceReviewFinish?.(null);
  const panel = document.querySelector('#voice-review');
  if (!panel) return Promise.resolve(null);
  panel.replaceChildren(); panel.hidden = false;
  const label = document.createElement('label');
  label.textContent = 'Check what Scold heard';
  const input = document.createElement('textarea'); input.rows = 2; input.value = String(event.text || '');
  label.append(input); panel.append(label);
  const options = document.createElement('div'); options.className = 'voice-review-options';
  for (const text of [...new Set(Array.isArray(event.alternatives) ? event.alternatives : [])].slice(0, 3)) {
    if (!text || text === input.value) continue;
    const choice = document.createElement('button'); choice.type = 'button'; choice.textContent = text;
    choice.onclick = () => { input.value = text; input.focus(); }; options.append(choice);
  }
  const use = document.createElement('button'), cancel = document.createElement('button');
  use.type = cancel.type = 'button'; use.textContent = 'Use text'; cancel.textContent = 'Discard';
  const actions = document.createElement('div'); actions.className = 'voice-review-options'; actions.append(use, cancel);
  panel.append(options, actions); input.focus();
  return new Promise(resolve => {
    const finish = value => { panel.hidden = true; panel.replaceChildren(); voiceReviewFinish = null; resolve(value); };
    voiceReviewFinish = finish;
    use.onclick = () => finish(input.value.trim() || null); cancel.onclick = () => finish(null);
  });
}
initializeSpeechLanguages();

function stopNativeSpeech() {
  if (!nativeSpeaking) return;
  nativeSpeaking = false;
  nativeSpeechGeneration++;
  window.fluffy?.stopSpeech?.().catch(() => {});
}
function speakNativeReply(text) {
  if (!window.fluffy?.speakText) { toast('Windows speech output is unavailable.'); return; }
  const generation = ++nativeSpeechGeneration;
  const utterance = { text: String(text).slice(0, 8000) };
  if (typeof trackSpokenText === 'function') trackSpokenText(utterance);
  nativeSpeaking = true;
  window.fluffy.speakText(utterance.text).catch(() => {
    if (generation === nativeSpeechGeneration) toast('Windows speech output could not start. Check your default audio device.');
  }).finally(() => {
    if (generation === nativeSpeechGeneration) nativeSpeaking = false;
    utterance.onend?.();
  });
}

async function loadVoicePreferences() {
  if (!window.fluffy) return;
  try { speakReplies = (await window.fluffy.getSettings()).speakReplies === true; } catch {}
}

function replyVoice(synthesis, text) {
  const voices = synthesis?.getVoices() || [], language = navigator.language || 'en';
  return globalThis.ScoldVoiceTurns ? ScoldVoiceTurns.pickVoice(voices, text, language)
    : voices.find(item => item.localService && item.lang.toLowerCase().startsWith(language.slice(0, 2).toLowerCase()));
}
function speakAgentReply(text, force = false) {
  // The live voice speaks for itself.
  if (typeof realtimeVoiceActive === 'function' && realtimeVoiceActive()) return;
  if (typeof voiceConversationActive === 'function' && voiceConversationActive()) force = true;
  if ((!speakReplies && !force) || !text) return;
  const synthesis = window.speechSynthesis;
  const voice = replyVoice(synthesis, text);
  if (!voice || typeof SpeechSynthesisUtterance !== 'function') {
    synthesis?.cancel();
    speakNativeReply(text);
    return;
  }
  stopNativeSpeech();
  synthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 8000));
  utterance.voice = voice;
  if (typeof trackSpokenText === 'function') trackSpokenText(utterance);
  synthesis.speak(utterance);
}

function streamAgentReply(taskId, text) {
  const id = String(taskId || ''), value = String(text || '');
  if (typeof realtimeVoiceActive === 'function' && realtimeVoiceActive()) return false;
  const forced = typeof voiceConversationActive === 'function' && voiceConversationActive();
  if (!id || !value || (!speakReplies && !forced)) return false;
  const synthesis = window.speechSynthesis;
  const voice = replyVoice(synthesis, text);
  if (!voice || typeof SpeechSynthesisUtterance !== 'function') return false;
  if (!streamedReply || streamedReply.taskId !== id) {
    synthesis.cancel();
    streamedReply = { taskId: id, source: '', pending: '', voice, queuedCharacters: 0 };
  }
  const state = streamedReply;
  if (value.length <= state.source.length) return value === state.source || state.source.startsWith(value);
  if (!value.startsWith(state.source)) { streamedReply = null; return false; }
  state.pending += value.slice(state.source.length);
  state.source = value;
  drainStreamedSpeech(state, false);
  return true;
}

function drainStreamedSpeech(state, final) {
  const enqueue = value => {
    const remaining = 8000 - state.queuedCharacters;
    const chunk = String(value || '').trim().slice(0, Math.max(0, remaining));
    if (!chunk) return;
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.voice = state.voice;
    if (typeof trackSpokenText === 'function') trackSpokenText(utterance);
    window.speechSynthesis.speak(utterance);
    state.queuedCharacters += chunk.length;
  };
  while (state.pending) {
    let end = -1;
    const boundary = /[.!?](?=\s|$)|\n+/g;
    for (const match of state.pending.matchAll(boundary)) {
      const next = match.index + match[0].length;
      if (next >= 24) { end = next; break; }
    }
    // Start talking at the first natural pause instead of waiting for the full sentence.
    if (end < 0 && !state.queuedCharacters) {
      const pause = [...state.pending.matchAll(/[,;:](?=\s)/g)].find(match => match.index >= 24);
      if (pause) end = pause.index + 1;
    }
    if (end < 0 && state.pending.length >= 180) {
      const space = state.pending.lastIndexOf(' ', 150);
      if (space >= 100) end = space;
    }
    if (end < 0) break;
    enqueue(state.pending.slice(0, end));
    state.pending = state.pending.slice(end).trimStart();
  }
  if (final && state.pending.trim()) enqueue(state.pending);
  if (final) state.pending = '';
}

function finishStreamingAgentReply(taskId, text) {
  const id = String(taskId || ''), state = streamedReply;
  if (!state || state.taskId !== id) return false;
  const finalText = String(text || '');
  if (!finalText.startsWith(state.source)) { streamedReply = null; return false; }
  state.pending += finalText.slice(state.source.length);
  state.source = finalText;
  drainStreamedSpeech(state, true);
  streamedReply = null;
  return state.queuedCharacters > 0;
}

function deliverAgentReply(taskId, text) {
  if (!finishStreamingAgentReply(taskId, text)) speakAgentReply(text);
}

function cancelStreamingAgentReply(taskId = '') {
  if (streamedReply && (!taskId || streamedReply.taskId === String(taskId))) streamedReply = null;
  window.speechSynthesis?.cancel();
  stopNativeSpeech();
}

function readLastAgentReply() {
  if (nativeSpeaking) { stopNativeSpeech(); return; }
  if (window.speechSynthesis?.speaking) { window.speechSynthesis.cancel(); return; }
  const messages = $$('#agent-thread .assistant-message');
  speakAgentReply(messages.at(-1)?.textContent, true);
}

let activeLocalDictation = null;
let localVoiceSubscribed = false;

function finishLocalDictation(notifyWindows = true) {
  const session = activeLocalDictation;
  if (!session) return;
  activeLocalDictation = null;
  voiceReviewFinish?.(null);
  session.button.classList.remove('listening');
  session.button.title = session.originalTitle;
  session.button.setAttribute('aria-pressed', 'false');
  session.indicator.remove();
  if (notifyWindows) (typeof stopSelectedVoice === 'function' ? stopSelectedVoice(session.id) : window.fluffy?.stopVoice(session.id))?.catch(() => {});
  setAgentMood('idle', 'Ready for your next step');
}

function stopActiveDictation() {
  finishLocalDictation(true);
}

function receiveLocalVoice(event) {
  const session = activeLocalDictation;
  if (!session || event.id !== session.id) return;
  if (!session.target.isConnected || !session.button.isConnected) { finishLocalDictation(); return; }
  if (event.type === 'ready') {
    session.indicator.textContent = `Listening locally · ${event.text} · Click the mic to stop`;
  } else if (event.type === 'partial') {
    session.indicator.textContent = `Listening · ${event.text}`;
  } else if (event.type === 'final') {
    if (uncertainVoice(event)) {
      void reviewVoiceTranscript(event).then(text => {
        if (!text || activeLocalDictation !== session) return;
        const target = session.target, before = target.value;
        target.value = before + (before && !/\s$/.test(before) ? ' ' : '') + text;
        target.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return;
    }
    const text = String(event.text || '').trim();
    if (text) {
      const target = session.target;
      const before = target.value;
      target.value = before + (before && !/\s$/.test(before) ? ' ' : '') + text;
      target.dispatchEvent(new Event('input', { bubbles: true }));
    }
    session.indicator.textContent = 'Listening locally · Click the mic to stop';
  } else if (event.type === 'notice') {
    session.indicator.textContent = `Listening · ${event.message}`;
  } else if (event.type === 'error') {
    finishLocalDictation(false);
    setAgentMood('sad', 'Voice typing needs attention');
    toast(`${event.message || 'Windows voice typing could not start.'} You can also use Windows + H.`);
  } else if (event.type === 'ended') {
    finishLocalDictation(false);
  }
}

function toggleLocalDictation(button, target) {
  if (!button || !target) return;
  if (typeof stopVoiceConversation === 'function') stopVoiceConversation();
  if (activeLocalDictation?.button === button) { finishLocalDictation(); return; }
  finishLocalDictation();
  if (!window.fluffy?.startVoice) {
    toast('Use Windows + H to dictate into this field.');
    target.focus();
    return;
  }
  if (!localVoiceSubscribed) {
    window.fluffy.onVoiceEvent(receiveLocalVoice);
    localVoiceSubscribed = true;
  }
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const indicator = document.createElement('div');
  indicator.className = 'voice-transcript';
  indicator.setAttribute('aria-live', 'polite');
  indicator.textContent = 'Starting Windows voice typing…';
  target.insertAdjacentElement('afterend', indicator);
  activeLocalDictation = { id, button, target, indicator, originalTitle: button.title };
  button.classList.add('listening');
  button.title = 'Stop voice typing';
  button.setAttribute('aria-pressed', 'true');
  target.focus();
  setAgentMood('listening', 'Listening…');
  (typeof startSelectedVoice === 'function' ? startSelectedVoice({ id, language: speechLanguage() }) : window.fluffy.startVoice({ id, language: speechLanguage() })).catch(error => {
    if (activeLocalDictation?.id !== id) return;
    finishLocalDictation(false);
    toast(error.message || 'Windows voice typing could not start. Try Windows + H.');
  });
}
