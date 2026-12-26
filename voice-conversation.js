// Continuous local speech recognition. Interim plans are read-only and are
// reused only when the final utterance matches the text that was planned.
let conversationVoice = null;
let queuedVoiceDirection = '';
let queuedVoiceCheckpoint = null;
let spokenVoiceText = '';
let spokenVoiceGeneration = 0;
let lastVoiceProgress = 0;
let spokenHistory = [];
let voiceListenerInstalled = false;
const voiceTextKey = text => String(text || '').toLowerCase().replace(/[\s.,!?]+/g, ' ').trim();
function isVoiceStopCommand(text) {
  return /^(?:(?:please )?(?:stop|cancel|pause)(?: (?:the |this )?task| working| now)?(?: please)?|رک جاؤ|روک دو|بند کرو|رکیں|रुको|रुक जाओ|बंद करो|काम रोको)$/.test(voiceTextKey(text));
}
function voiceConversationActive() { return !!conversationVoice; }
function trackSpokenText(utterance) {
  const generation = ++spokenVoiceGeneration;
  spokenVoiceText = voiceTextKey(utterance.text);
  const entry = { text: utterance.text, endedAt: null };
  spokenHistory = [...spokenHistory, entry].slice(-12);
  utterance.onstart = () => {
    utterance.__scoldSpeechGeneration = ++spokenVoiceGeneration;
    spokenVoiceText = voiceTextKey(utterance.text);
  };
  utterance.onend = utterance.onerror = () => { entry.endedAt ??= Date.now(); setTimeout(() => {
    const activeGeneration = utterance.__scoldSpeechGeneration || generation;
    if (activeGeneration === spokenVoiceGeneration) spokenVoiceText = '';
  }, 600); };
}
// What Scold was saying when this speech reached the microphone. Online
// recognition answers later, so it reports how long ago the speech ended.
function spokenAround(event) {
  const speaking = nativeSpeaking || !!window.speechSynthesis?.speaking;
  const timed = Number.isFinite(event.quietMs), heardAt = Date.now() - (timed ? event.quietMs : 0);
  return spokenHistory.filter(entry => entry.endedAt === null ? speaking : heardAt <= entry.endedAt + (timed ? 700 : 1500));
}
function ownVoice(event, text) {
  const spoken = spokenAround(event);
  if (!spoken.length || globalThis.ScoldVoiceTurns?.approvalAnswer(text)) return false;
  if (spoken.some(entry => globalThis.ScoldVoiceTurns?.soundsLike(text, entry.text))) return true;
  // Unclear words heard over Scold's own voice are not worth a question.
  return event.type === 'final' && !conversationVoice?.heldSpeech && typeof uncertainVoice === 'function' && uncertainVoice(event);
}
function voiceProgress(text) {
  if (!conversationVoice || nativeSpeaking || window.speechSynthesis?.speaking || Date.now() - lastVoiceProgress < 15000) return;
  lastVoiceProgress = Date.now();
  speakAgentReply(String(text).slice(0, 160), true);
}
// A short spoken sign of life when a request takes longer than a natural pause.
function acknowledgeSoon(session) {
  clearTimeout(session.ackTimer);
  session.ackTimer = setTimeout(() => {
    if (conversationVoice !== session || !(isSubmittingTask || activeAgentRun || activeScreenTask)) return;
    if (nativeSpeaking || window.speechSynthesis?.speaking || activeAgentRun?.voiceApproval) return;
    lastVoiceProgress = Date.now();
    speakAgentReply('On it.', true);
  }, 1200);
}
function cancelVoicePreview(session) {
  clearTimeout(session.previewTimer);
  if (session.previewId) window.fluffy.cancelAgentTask(session.previewId);
  session.previewId = ''; session.preview = null;
}
function stopVoiceConversation(reason = '') {
  const session = conversationVoice;
  if (!session) return;
  conversationVoice = null;
  if (typeof voiceReviewFinish !== 'undefined') voiceReviewFinish?.(null);
  session.ended = true; session.stopBargeIn?.();
  if (typeof dropHeldSpeech === 'function') dropHeldSpeech(session);
  clearTimeout(session.finalTimer); cancelVoicePreview(session);
  (typeof stopSelectedVoice === 'function' ? stopSelectedVoice(session.id) : window.fluffy.stopVoice(session.id)).catch(() => {});
  if (typeof cancelStreamingAgentReply === 'function') cancelStreamingAgentReply();
  else window.speechSynthesis?.cancel();
  const button = document.querySelector('#voice-conversation');
  document.querySelector('#mic')?.setAttribute('aria-pressed', 'false');
  document.querySelector('#mic')?.classList.remove('listening');
  const status = document.querySelector('#voice-conversation-status');
  if (button) { button.textContent = 'Start voice conversation'; button.setAttribute('aria-pressed', 'false'); }
  // Keep the reason on screen when voice stops by itself.
  if (status) { status.hidden = !reason; status.textContent = reason; }
}
function prepareVoicePreview(session, text, delay = 700) {
  const key = voiceTextKey(text);
  // Preserve an in-flight preview when the final transcript has the same text.
  if (session.preview?.key === key) return;
  cancelVoicePreview(session);
  // Commands Scold runs by itself need no plan.
  if (globalThis.ScoldLocalCommands?.parseInstantCommand?.(text, { previous: typeof lastInstantCommand === 'undefined' ? null : lastInstantCommand })) return;
  if (key.length < 12 || isSubmittingTask || activeAgentRun || activeScreenTask || typeof pendingOfficeContext !== 'undefined' && pendingOfficeContext) return;
  session.previewTimer = setTimeout(() => {
    if (conversationVoice !== session) return;
    const id = 'voice-preview-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    session.previewId = id;
    const history = $$('#agent-thread > [data-role]').slice(-12).map(node => ({ role: node.dataset.role, content: messageText(node) }));
    const promise = Promise.resolve().then(() => window.fluffy.planTask({ taskId: id, prompt: text, history,
      workspaceContext: getActiveSpaceContext(), workMethod: $('#task-method').value,
      taskMode: $('#task-mode').value, selectedDesktopTarget: $('#screen-window-select').value || '' }));
    promise.cancel = () => window.fluffy.cancelAgentTask(id);
    promise.catch(() => {});
    session.preview = { key, promise };
  }, delay);
}
function routeVoiceDirection(text) {
  const direction = String(text || '').trim();
  if (!direction) return false;
  if (isVoiceStopCommand(direction)) {
    queuedVoiceDirection = ''; queuedVoiceCheckpoint = null;
    if (isSubmittingTask && !activeAgentRun && !activeScreenTask) submissionCancelled = true;
    stopAgentRun();
    stopScreenTaskOnNavigation('Task stopped by your request.');
    return true;
  }
  if (activeScreenTask) {
    activeScreenTask.pendingDirections.push(direction);
    activeScreenTask.pendingDirections = activeScreenTask.pendingDirections.slice(-8);
    cancelScreenExecution(activeScreenTask);
    saveScreenTaskCheckpoint(activeScreenTask, 'ready');
    if (activeScreenTask.busy && activeScreenTask.captureId) {
      window.fluffy.cancelDesktopAnalysis?.(activeScreenTask.captureId);
    }
    toast('Direction queued for the next desktop step.');
    return true;
  }
  if (activeAgentRun || isSubmittingTask) {
    const original = queuedVoiceDirection || activeAgentRun?.prompt || (isSubmittingTask ? submittingPrompt : '');
    queuedVoiceDirection = (original ? original + '\nNew direction: ' : '') + direction +
      (original ? '\nContinue from the current state. Do not repeat completed actions. Verify any interrupted step before acting.' : '');
    queuedVoiceDirection = queuedVoiceDirection.slice(0, 16000);
    if (isSubmittingTask && !activeAgentRun) submissionCancelled = true;
    const hadActiveRun = !!activeAgentRun;
    if (hadActiveRun) activeAgentRun.redirectRequested = true;
    const checkpoint = stopAgentRun();
    if (hadActiveRun) queuedVoiceCheckpoint = checkpoint
      ? { ...checkpoint, prompt: queuedVoiceDirection } : null;
    else if (queuedVoiceCheckpoint) queuedVoiceCheckpoint = { ...queuedVoiceCheckpoint, prompt: queuedVoiceDirection };
    return true;
  }
  return false;
}
function drainVoiceDirection() {
  if (!queuedVoiceDirection || isSubmittingTask || activeAgentRun || activeScreenTask) return;
  const next = queuedVoiceDirection, checkpoint = queuedVoiceCheckpoint;
  queuedVoiceDirection = ''; queuedVoiceCheckpoint = null;
  setTimeout(() => { void sendTask(next, null, checkpoint); }, 0);
}
function receiveConversationVoice(event) {
  const session = conversationVoice;
  if (!session || event.id !== session.id) return;
  const status = $('#voice-conversation-status');
  if (event.type === 'ready') {
    status.textContent = 'Listening · speak or type at any time';
    return;
  }
  if (event.type === 'recovering') {
    clearTimeout(session.finalTimer); cancelVoicePreview(session); session.parts = [];
    status.textContent = 'Reconnecting microphone · attempt ' + event.attempt + ' of 3';
    return;
  }
  if (event.type === 'notice') { status.textContent = 'Listening · ' + event.message; return; }
  if (event.type === 'error' || event.type === 'ended') {
    const reason = event.message || 'Voice recognition stopped.';
    stopVoiceConversation('Voice stopped · ' + reason);
    if (event.type === 'error') toast(reason);
    return;
  }
  if (!['partial', 'final'].includes(event.type)) return;
  let text = String(event.text || '').trim(), key = voiceTextKey(text);
  // A stop must remain available even when the spoken reply contains that word.
  // Matching echoes are otherwise ignored to avoid feeding speech back to the agent.
  const stoppingActiveTask = isVoiceStopCommand(text) && (activeAgentRun || activeScreenTask || isSubmittingTask);
  if (stoppingActiveTask && session.pendingReview && typeof voiceReviewFinish === 'function') voiceReviewFinish(null);
  if (!key || (!stoppingActiveTask && spokenVoiceText && (spokenVoiceText.includes(key) || key.includes(spokenVoiceText)))) return;
  if (!stoppingActiveTask && ownVoice(event, text)) return;
  if (session.pendingReview && !stoppingActiveTask) return;
  if (!stoppingActiveTask && document.querySelector('#voice-wake')?.checked) {
    // Background talk must not start, redirect or question anything.
    const busy = activeAgentRun || activeScreenTask || isSubmittingTask;
    const command = globalThis.ScoldVoiceTurns?.wakeCommand(text);
    if (command != null) {
      if (event.type === 'partial') { status.textContent = 'Listening · ' + text; return; }
      session.awakeUntil = Date.now() + 20000;
      if (!command) { status.textContent = 'Listening · go ahead'; return; }
      text = command; key = voiceTextKey(text);
    } else {
      const answering = activeAgentRun?.voiceApproval && globalThis.ScoldVoiceTurns?.approvalAnswer(text);
      if (!answering && !session.parts.length && Date.now() > (session.awakeUntil || 0)) {
        status.textContent = busy ? 'Working · say “Hey Scold” to redirect, or “stop”' : 'Say “Hey Scold” to start'; return;
      }
    }
  }
  if (event.type === 'final' && !stoppingActiveTask && typeof uncertainVoice === 'function' && uncertainVoice(event)) {
    clearTimeout(session.finalTimer); cancelVoicePreview(session); session.parts = [];
    session.pendingReview = true;
    status.textContent = 'Check the transcript before continuing';
    void reviewVoiceTranscript(event).then(corrected => {
      session.pendingReview = false;
      if (conversationVoice !== session) return;
      status.textContent = 'Listening · speak or type at any time';
      if (corrected && !routeVoiceDirection(corrected)) void sendTask(corrected);
    });
    return;
  }
  // A clear yes or no answers a waiting question instead of redirecting the task.
  const approval = typeof activeAgentRun !== 'undefined' && activeAgentRun?.voiceApproval;
  if (approval && event.type === 'final') {
    const reply = globalThis.ScoldVoiceTurns?.approvalAnswer(text);
    if (reply) {
      clearTimeout(session.finalTimer); cancelVoicePreview(session); session.parts = [];
      if (reply === 'yes' && !approval.allowed) status.textContent = 'Use the button in Scold to approve a payment';
      else { status.textContent = reply === 'yes' ? 'Listening · Approved' : 'Listening · Declined'; approval.answer(reply === 'yes'); }
      return;
    }
  }
  // "Um", "okay" and "thanks" are not requests, even while a task runs.
  if (!session.parts.length && event.type === 'final' && globalThis.ScoldVoiceTurns?.isFiller(text)) { clearTimeout(session.finalTimer); return; }
  // Repeated partial stop recognition is enough to stop safely. A single
  // partial can still change as the recognizer finishes the utterance.
  if (event.type === 'partial') {
    const repeatedStop = session.lastPartialStop === key && isVoiceStopCommand(text);
    session.lastPartialStop = isVoiceStopCommand(text) ? key : '';
    if (repeatedStop) {
      clearTimeout(session.finalTimer); cancelVoicePreview(session); session.parts = [];
      routeVoiceDirection(text); return;
    }
  } else session.lastPartialStop = '';
  if (nativeSpeaking || window.speechSynthesis?.speaking) {
    // A stable partial can interrupt speech before the final transcript arrives.
    // Task directions still wait for the final transcript.
    const stable = event.type === 'final' || session.heldSpeech || isVoiceStopCommand(text) ||
      (key.length >= 4 && session.lastBargeIn === key);
    session.lastBargeIn = key;
    if (stable) { if (typeof dropHeldSpeech === 'function') dropHeldSpeech(session); window.speechSynthesis?.cancel(); stopNativeSpeech(); status.textContent = 'Listening · Speech interrupted'; }
  } else session.lastBargeIn = '';
  // A final stop command should interrupt work without waiting for the normal
  // sentence-completion delay. Partial recognition can still change.
  if (event.type === 'final' && isVoiceStopCommand(text)) {
    clearTimeout(session.finalTimer);
    cancelVoicePreview(session);
    session.parts = [];
    status.textContent = 'Listening · Task stopped';
    routeVoiceDirection(text);
    return;
  }
  if (event.type === 'final' && (activeAgentRun || activeScreenTask || isSubmittingTask)) {
    clearTimeout(session.finalTimer); cancelVoicePreview(session); session.parts = [];
    status.textContent = 'Listening · Direction received';
    routeVoiceDirection(text); return;
  }
  const combined = [...session.parts, text].join(' ').trim();
  status.textContent = 'Listening · ' + combined;
  if (event.type === 'partial') { window.fluffy.warmModel?.(); prepareVoicePreview(session, combined); return; }
  session.parts.push(text);
  // The words are final, so plan during the pause that follows them.
  prepareVoicePreview(session, session.parts.join(' '), 60);
  clearTimeout(session.finalTimer);
  const finishTurn = () => {
    if (conversationVoice !== session) return;
    // Online recognition returns late. Wait if the person has already started talking again.
    if (typeof onlineVoiceSessions !== 'undefined' && onlineVoiceSessions.get(session.id)?.talking?.()) {
      session.finalTimer = setTimeout(finishTurn, 300); return;
    }
    if (session.awakeUntil) session.awakeUntil = Date.now() + 20000;
    const request = session.parts.join(' ').trim();
    const prepared = session.preview?.key === voiceTextKey(request) ? session.preview.promise : null;
    session.parts = [];
    if (prepared) {
      clearTimeout(session.previewTimer);
      session.previewId = ''; session.preview = null;
    } else cancelVoicePreview(session);
    status.textContent = 'Listening · speak or type at any time';
    if (!request) return;
    if (routeVoiceDirection(request)) return;
    void sendTask(request, prepared);
    acknowledgeSoon(session);
  };
  session.finalTimer = setTimeout(finishTurn, globalThis.ScoldVoiceTurns?.remainingDelay(session.parts.join(' '), event.quietMs) ?? 850);
}
// Windows recognition is weak at free speech. Offer the person's own online provider
// once, and never send microphone audio anywhere before they agree.
let speechChoicePending = false;
async function withSpeechChoice(start) {
  const engine = document.querySelector('#voice-engine'), panel = document.querySelector('#voice-review');
  let asked = true;
  try { asked = localStorage.getItem('scold-speech-choice') === 'done'; } catch {}
  if (speechChoicePending) return;
  if (asked || !engine || !panel || engine.value !== 'windows' || conversationVoice) return void start();
  speechChoicePending = true;
  try {
    const settings = await window.fluffy.getSettings(), ready = settings.configuredProviders || [];
    const choice = [settings.provider, 'gemini', 'groq'].find(id => ['gemini', 'groq'].includes(id) && ready.includes(id));
    if (choice) {
      const name = choice === 'gemini' ? 'Gemini' : 'Groq', company = choice === 'gemini' ? 'Google' : 'Groq';
      const picked = await new Promise(resolve => {
        const text = document.createElement('p'), actions = document.createElement('div');
        text.textContent = 'Windows speech recognition often gets words wrong. ' + name + ' understands speech better, including Urdu, Hindi and mixed speech. ' +
          'It uses your saved ' + name + ' key and sends your microphone audio to ' + company + ' while voice is on.';
        actions.className = 'voice-review-options';
        for (const [label, value] of [['Use ' + name, choice], ['Keep Windows', 'windows']]) {
          const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
          button.onclick = () => resolve(value); actions.append(button);
        }
        panel.replaceChildren(text, actions); panel.hidden = false;
      });
      panel.replaceChildren(); panel.hidden = true;
      if (picked !== 'windows') { engine.value = picked; engine.dispatchEvent(new Event('change')); }
      try { localStorage.setItem('scold-speech-choice', 'done'); } catch {}
    }
  } catch {} finally { speechChoicePending = false; }
  start();
}
function toggleVoiceConversation() {
  if (typeof realtimeVoiceActive === 'function' && realtimeVoiceActive()) return stopRealtimeVoice();
  if (conversationVoice) return stopVoiceConversation();
  stopActiveDictation();
  if (document.querySelector('#voice-engine')?.value === 'openai-live' && typeof startRealtimeVoice === 'function') return void startRealtimeVoice();
  if (!voiceListenerInstalled) { window.fluffy.onVoiceEvent(receiveConversationVoice); voiceListenerInstalled = true; }
  const id = 'conversation-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  conversationVoice = { id, parts: [], previewId: '', preview: null };
  if (typeof startBargeIn === 'function') {
    const session = conversationVoice;
    // Online recognition returns words later than Windows, so hold the reply longer for it.
    const wait = ['gemini', 'groq', 'whisper-local'].includes(document.querySelector('#voice-engine')?.value) ? 4000 : 2500;
    void startBargeIn(session, () => {
      if (conversationVoice !== session) return;
      session.bargedAt = Date.now();
      holdSpeech(session, wait);
      $('#voice-conversation-status').textContent = 'Listening · go ahead';
    }).catch(() => {});
  }
  const button = $('#voice-conversation'), status = $('#voice-conversation-status');
  $('#mic').setAttribute('aria-pressed', 'true'); $('#mic').classList.add('listening');
  button.textContent = 'Stop voice conversation'; button.setAttribute('aria-pressed', 'true');
  status.hidden = false; status.textContent = 'Starting continuous voice…';
  const options = { id, language: typeof speechLanguage === 'function' ? speechLanguage() : navigator.language || 'en-US', continuous: true };
  (typeof startSelectedVoice === 'function' ? startSelectedVoice(options) : window.fluffy.startVoice(options)).catch(error => {
    if (conversationVoice?.id !== id) return;
    const reason = error.message || 'Voice conversation could not start.';
    stopVoiceConversation('Voice stopped · ' + reason); toast(reason);
  });
}
