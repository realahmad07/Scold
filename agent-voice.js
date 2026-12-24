let speakReplies = false;

async function loadVoicePreferences() {
  if (!window.fluffy) return;
  try { speakReplies = (await window.fluffy.getSettings()).speakReplies === true; } catch {}
}

function speakAgentReply(text, force = false) {
  if (typeof voiceConversationActive === 'function' && voiceConversationActive()) force = true;
  if ((!speakReplies && !force) || !text) return;
  const synthesis = window.speechSynthesis;
  const voice = synthesis?.getVoices().find(item => item.localService && item.lang.toLowerCase().startsWith((navigator.language || 'en').slice(0, 2).toLowerCase()));
  if (!voice) { if (force) toast('No matching local voice is available on this PC.'); return; }
  synthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 8000));
  utterance.voice = voice;
  if (typeof trackSpokenText === 'function') trackSpokenText(utterance);
  synthesis.speak(utterance);
}

function readLastAgentReply() {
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
  session.button.classList.remove('listening');
  session.button.title = session.originalTitle;
  session.button.setAttribute('aria-pressed', 'false');
  session.indicator.remove();
  if (notifyWindows) window.fluffy?.stopVoice(session.id).catch(() => {});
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
    const text = String(event.text || '').trim();
    if (text) {
      const target = session.target;
      const before = target.value;
      target.value = before + (before && !/\s$/.test(before) ? ' ' : '') + text;
      target.dispatchEvent(new Event('input', { bubbles: true }));
    }
    session.indicator.textContent = 'Listening locally · Click the mic to stop';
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
  window.fluffy.startVoice({ id, language: navigator.language || 'en-US' }).catch(error => {
    if (activeLocalDictation?.id !== id) return;
    finishLocalDictation(false);
    toast(error.message || 'Windows voice typing could not start. Try Windows + H.');
  });
}
