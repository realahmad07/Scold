// Browser microphone capture is used only after the user selects Groq.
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
  if (document.querySelector('#voice-engine')?.value !== 'groq') return window.fluffy.startVoice(options);
  return startGroqVoice(options);
}
async function startGroqVoice({ id, language }) {
  const emit = event => {
    if (id.startsWith('conversation-')) receiveConversationVoice({ ...event, id });
    else receiveLocalVoice({ ...event, id });
  };
  const session = { stopped: false, queue: Promise.resolve(), pending: 0 };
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
    function record() {
      if (session.stopped) return;
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      session.recorder = recorder;
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        if (session.stopped || !heard || voiced < 200 || !chunks.length) return;
        if (session.pending >= 3) {
          emit({ type: 'error', message: 'Voice transcription is falling behind. Restart voice to continue.' });
          void stopSelectedVoice(id);
          return;
        }
        const blob = new Blob(chunks, { type: 'audio/webm' });
        session.pending++;
        session.queue = session.queue.then(async () => {
          if (session.stopped) return;
          const audio = await blob.arrayBuffer();
          if (session.stopped) return;
          const result = await window.fluffy.transcribeVoice(audio, language || 'auto', id);
          if (!session.stopped && result.text) emit({ type: 'final', ...result });
        }).catch(error => {
          if (session.stopped) return;
          emit({ type: 'error', message: error.message || 'Groq transcription failed.' });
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
      if (Math.sqrt(energy / samples.length) > 0.014) {
        heard = true; lastSpeech = now; voiced += 100;
      }
      if ((heard && now - lastSpeech > 850) || now - started > 12000) session.recorder.stop();
    }, 100);
    stream.getAudioTracks().forEach(track => { track.onended = () => {
      if (!session.stopped) { emit({ type: 'error', message: 'Microphone disconnected.' }); void stopSelectedVoice(id); }
    }; });
    emit({ type: 'ready', text: 'Groq multilingual' });
  } catch (error) {
    if (!session.stopped) { await stopSelectedVoice(id); throw error; }
  }
}
if (typeof window !== 'undefined') window.fluffy?.onVoiceShutdown?.(() => {
  if (typeof stopActiveDictation === 'function') stopActiveDictation();
  if (typeof stopVoiceConversation === 'function') stopVoiceConversation();
});
