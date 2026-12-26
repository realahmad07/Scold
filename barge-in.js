// Lets the user talk over Scold's own voice. Audio is measured, never recorded or sent.
function speechPlaying() { return nativeSpeaking || !!window.speechSynthesis?.speaking; }
async function startBargeIn(session, interrupt) {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext !== 'function') return;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }, video: false }); }
  catch { return; } // Speech recognition can still interrupt once it hears words.
  if (session.ended) { stream.getTracks().forEach(track => track.stop()); return; }
  const context = new AudioContext(), analyser = context.createAnalyser();
  analyser.fftSize = 1024; context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize), detector = ScoldVoiceTurns.createBargeInDetector();
  const timer = setInterval(() => {
    if (session.heldSpeech) return;
    analyser.getFloatTimeDomainData(samples);
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    if (detector.feed(Math.sqrt(energy / samples.length), speechPlaying(), Date.now())) interrupt();
  }, 50);
  session.stopBargeIn = () => { clearInterval(timer); clearTimeout(session.holdTimer); stream.getTracks().forEach(track => track.stop()); void context.close().catch(() => {}); };
}
// Pause first: a cough or a door should not lose the rest of the reply.
function holdSpeech(session, wait) {
  const synthesis = window.speechSynthesis;
  if (nativeSpeaking) { stopNativeSpeech(); return; }
  if (!synthesis?.speaking) return;
  synthesis.pause(); session.heldSpeech = true;
  clearTimeout(session.holdTimer);
  session.holdTimer = setTimeout(() => { if (session.heldSpeech) { session.heldSpeech = false; synthesis.resume(); } }, wait);
}
function dropHeldSpeech(session) {
  clearTimeout(session.holdTimer);
  if (!session.heldSpeech) return;
  session.heldSpeech = false;
  // A paused queue stays paused for later replies unless it is resumed after clearing.
  if (typeof cancelStreamingAgentReply === 'function') cancelStreamingAgentReply();
  else window.speechSynthesis?.cancel();
  window.speechSynthesis?.resume();
}
