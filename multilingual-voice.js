// Browser microphone capture is used only after the user selects Gemini, Groq or local Whisper.
// Local Whisper servers read WAV, so convert the recording to 16 kHz mono first.
function encodeWav(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, value < 0 ? value * 32768 : value * 32767, true);
  }
  return view.buffer;
}
async function toWav(audio) {
  const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(audio);
  const context = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 16000)), 16000);
  const source = context.createBufferSource(); source.buffer = decoded; source.connect(context.destination); source.start();
  return encodeWav((await context.startRendering()).getChannelData(0), 16000);
}
const onlineVoiceSessions = new Map();
function stopSelectedVoice(id) {
  const session = onlineVoiceSessions.get(id);
  if (!session) return window.fluffy.stopVoice(id);
  onlineVoiceSessions.delete(id);
  session.stopped = true;
  clearInterval(session.timer);
  if (session.recorder?.state === 'recording') session.recorder.stop();
  session.stream?.getTracks().forEach(track => track.stop());
  if (session.context) void session.context.close().catch(() => {});
  void window.fluffy.cancelVoiceTranscription(id).catch(() => {});
  return Promise.resolve(true);
}
function startSelectedVoice(options) {
  const engine = document.querySelector('#voice-engine')?.value;
  if (['gemini', 'groq', 'whisper-local'].includes(engine)) return startGroqVoice({ ...options, engine });
  if (engine === 'openai-live' && !/Windows/i.test(navigator.userAgent)) return Promise.reject(new Error('Dictation needs Gemini, Groq or local Whisper here. Live voice is for conversation.'));
  return window.fluffy.startVoice(options);
}
async function startGroqVoice({ id, language, engine = 'groq' }) {
  const local = engine === 'whisper-local', wav = local || engine === 'gemini';
  const emit = event => {
    if (id.startsWith('conversation-')) receiveConversationVoice({ ...event, id });
    else receiveLocalVoice({ ...event, id });
  };
  const session = { stopped: false, queue: Promise.resolve(), pending: 0, failures: 0 };
  onlineVoiceSessions.set(id, session);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false
    });
    if (session.stopped) { stream.getTracks().forEach(track => track.stop()); return; }
    session.stream = stream;
    const context = new AudioContext();
    session.context = context;
    await context.resume();
    if (session.stopped) return;
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm'].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('WebM microphone recording is unavailable.');
    let lastSpeech = 0, started = 0, voiced = 0, heard = false;
    session.talking = () => heard && Date.now() - lastSpeech < 400;
    const isSpeech = ScoldVoiceTurns.createSpeechDetector();
    // The speakers reach the microphone, so ignore it while Scold talks unless the
    // person talks over the reply. The limit covers a voice that never reports its end.
    let ownSince = 0, ownUntil = 0;
    function hearingItself(now) {
      const talk = id.startsWith('conversation-') && typeof conversationVoice !== 'undefined' ? conversationVoice : null;
      if (!talk || talk.heldSpeech || now - (talk.bargedAt || 0) < 5000) { ownSince = ownUntil = 0; return false; }
      if (typeof speechPlaying === 'function' && speechPlaying()) { ownSince ||= now; ownUntil = now + 350; }
      else if (now > ownUntil) ownSince = 0;
      return !!ownSince && now - ownSince < 90000;
    }
    function record() {
      if (session.stopped) return;
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      session.recorder = recorder;
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        if (session.stopped || !heard || voiced < 200 || !chunks.length) return;
        if (session.pending >= 3) {
          emit({ type: 'notice', message: 'transcription is slow, so the last phrase was missed. Please say it again.' });
          return;
        }
        const spokeUntil = lastSpeech;
        const blob = new Blob(chunks, { type: 'audio/webm' });
        session.pending++;
        emit({ type: 'notice', message: 'working out what you said…' });
        session.queue = session.queue.then(async () => {
          if (session.stopped) return;
          let audio = await blob.arrayBuffer();
          if (wav) audio = await toWav(audio);
          if (session.stopped) return;
          const result = await window.fluffy.transcribeVoice(audio, language || 'auto', id, engine);
          session.failures = 0;
          if (!session.stopped && !result.text) emit({ type: 'notice', message: 'speak or type at any time' });
          if (!session.stopped && result.text) emit({ type: 'final', ...result, quietMs: Date.now() - spokeUntil });
        }).catch(error => {
          if (session.stopped) return;
          const message = String(error.message || 'Voice transcription failed.').replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '');
          // One dropped request should not end the conversation. A wrong key or missing server should.
          if (++session.failures < 3 && !/API key|No Whisper server|setting/i.test(message)) {
            emit({ type: 'notice', message: 'that phrase was not transcribed. Please say it again.' });
            return;
          }
          emit({ type: 'error', message });
          void stopSelectedVoice(id);
        }).finally(() => { session.pending--; });
      };
      recorder.onerror = () => {
        if (!session.stopped) { emit({ type: 'error', message: 'Microphone recording failed.' }); void stopSelectedVoice(id); }
      };
      recorder.start();
      started = Date.now(); lastSpeech = 0; voiced = 0; heard = false;
    }
    // Each recording is a complete WebM file. Start the next one after stop
    // has delivered its data so silence boundaries do not overlap.
    function beginSegment() {
      record();
      const recorder = session.recorder;
      const finish = recorder.onstop;
      recorder.onstop = event => {
        finish(event);
        if (!session.stopped) {
          try { beginSegment(); }
          catch { emit({ type: 'error', message: 'Microphone recording could not continue.' }); void stopSelectedVoice(id); }
        }
      };
    }
    beginSegment();
    session.timer = setInterval(() => {
      if (session.stopped || session.recorder?.state !== 'recording') return;
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      const now = Date.now();
      const speech = isSpeech(Math.sqrt(energy / samples.length));
      if (hearingItself(now)) {
        // Keep the recording short so an interruption starts nearly clean.
        heard = false; voiced = 0;
        if (now - started > 800) session.recorder.stop();
        return;
      }
      if (speech) {
        if (!heard) window.fluffy.warmModel?.();
        if (voiced === 200) emit({ type: 'notice', message: 'hearing you…' });
        heard = true; lastSpeech = now; voiced += 100;
      }
      if ((heard && now - lastSpeech > 800) || now - started > 12000) session.recorder.stop();
    }, 100);
    stream.getAudioTracks().forEach(track => { track.onended = () => {
      if (!session.stopped) { emit({ type: 'error', message: 'Microphone disconnected.' }); void stopSelectedVoice(id); }
    }; });
    emit({ type: 'ready', text: local ? 'Local Whisper' : engine === 'gemini' ? 'Gemini' : 'Groq multilingual' });
  } catch (error) {
    if (!session.stopped) { await stopSelectedVoice(id); throw error; }
  }
}
if (typeof window !== 'undefined') window.fluffy?.onVoiceShutdown?.(() => {
  if (typeof stopActiveDictation === 'function') stopActiveDictation();
  if (typeof stopVoiceConversation === 'function') stopVoiceConversation();
});
