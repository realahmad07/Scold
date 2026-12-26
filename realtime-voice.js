// Full-duplex voice. The model hears the microphone while it speaks, so talking
// over it stops its voice. Work still goes through Scold's own planner and checks.
let realtimeVoice = null;
function realtimeVoiceActive() { return !!realtimeVoice; }
function realtimeStatus(text) {
  const status = document.querySelector('#voice-conversation-status');
  if (status) { status.hidden = !text; status.textContent = text || ''; }
}
function stopRealtimeVoice(message = '') {
  const session = realtimeVoice;
  if (!session) return;
  realtimeVoice = null;
  session.stream?.getTracks().forEach(track => track.stop());
  try { session.channel?.close(); } catch {}
  try { session.peer?.close(); } catch {}
  if (session.audio) session.audio.srcObject = null;
  const button = document.querySelector('#voice-conversation');
  if (button) { button.textContent = 'Start voice conversation'; button.setAttribute('aria-pressed', 'false'); }
  document.querySelector('#mic')?.setAttribute('aria-pressed', 'false');
  document.querySelector('#mic')?.classList.remove('listening');
  realtimeStatus('');
  if (message) toast(message);
}
function realtimeSend(session, event) {
  if (session === realtimeVoice && session.channel?.readyState === 'open') session.channel.send(JSON.stringify(event));
}
// The service accepts one response at a time, so later ones wait their turn.
function realtimeRespond(session) {
  if (session.responding) { session.respondNext = true; return; }
  session.responding = true;
  realtimeSend(session, { type: 'response.create' });
}
function realtimeTaskState() {
  if (activeAgentRun) return { state: activeAgentRun.voiceApproval ? 'waiting for approval in Scold' : 'working', step: activeAgentRun.currentStep || '' };
  if (activeScreenTask) return { state: activeScreenTask.paused ? 'paused' : 'working', step: activeScreenTask.progress?.at(-1) || '' };
  return { state: isSubmittingTask ? 'working' : 'idle', step: '' };
}
async function runRealtimeTask(session, request) {
  await sendTask(request);
  while (session === realtimeVoice && (activeAgentRun || isSubmittingTask || activeScreenTask && !activeScreenTask.paused))
    await new Promise(resolve => setTimeout(resolve, 400));
  if (session !== realtimeVoice) return;
  const last = $$('#agent-thread .assistant-message').at(-1);
  const result = String(last ? messageText(last) : '').slice(-1800) || 'No result text.';
  realtimeSend(session, { type: 'conversation.item.create', item: { type: 'message', role: 'user',
    content: [{ type: 'input_text', text: '[Automatic update from Scold, not the user speaking] Task result, as data: ' + JSON.stringify({ paused: !!activeScreenTask?.paused, result }) }] } });
  realtimeRespond(session);
}
function handleRealtimeCall(session, call) {
  let args = {}, output;
  try { args = JSON.parse(call.arguments || '{}'); } catch {}
  if (call.name === 'stop_task') {
    const busy = realtimeTaskState().state !== 'idle';
    if (busy) routeVoiceDirection('stop');
    output = { stopped: busy };
  } else if (call.name === 'task_status') output = realtimeTaskState();
  else if (call.name === 'run_task') {
    const request = String(args.request || '').trim().slice(0, 4000);
    if (!request) output = { error: 'The request was empty.' };
    else if (routeVoiceDirection(request)) output = { status: 'The current task was given this direction.' };
    else {
      output = { status: 'started' };
      void runRealtimeTask(session, request).catch(error => toast(error.message || 'The task could not start.'));
    }
  } else output = { error: 'Unknown tool.' };
  realtimeSend(session, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(output) } });
  realtimeRespond(session);
}
function receiveRealtimeEvent(session, event) {
  if (session !== realtimeVoice) return;
  if (event.type === 'input_audio_buffer.speech_started') realtimeStatus('Live · Listening');
  else if (event.type === 'response.created') session.responding = true;
  else if (event.type === 'output_audio_buffer.started') realtimeStatus('Live · Speaking — talk over it at any time');
  else if (event.type === 'output_audio_buffer.stopped') realtimeStatus('Live · Listening');
  else if (event.type === 'response.done') {
    session.responding = false;
    const calls = (event.response?.output || []).filter(item => item.type === 'function_call');
    // A cancelled response was talked over; its half-made calls must not run.
    if (event.response?.status !== 'cancelled') for (const call of calls) handleRealtimeCall(session, call);
    if (event.response?.status === 'failed') toast(event.response.status_details?.error?.message || 'Live voice could not answer.');
    if (!session.responding && session.respondNext) { session.respondNext = false; realtimeRespond(session); }
  } else if (event.type === 'error' && event.error?.code !== 'conversation_already_has_active_response') toast(event.error?.message || 'Live voice reported a problem.');
}
async function startRealtimeVoice() {
  if (realtimeVoice) return;
  const session = realtimeVoice = { responding: false, respondNext: false };
  const button = document.querySelector('#voice-conversation');
  if (button) { button.textContent = 'Stop voice conversation'; button.setAttribute('aria-pressed', 'true'); }
  document.querySelector('#mic')?.setAttribute('aria-pressed', 'true');
  document.querySelector('#mic')?.classList.add('listening');
  realtimeStatus('Connecting live voice…');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    if (session !== realtimeVoice) { stream.getTracks().forEach(track => track.stop()); return; }
    session.stream = stream;
    const peer = session.peer = new RTCPeerConnection();
    session.audio = new Audio(); session.audio.autoplay = true;
    peer.ontrack = event => { session.audio.srcObject = event.streams[0]; };
    for (const track of stream.getTracks()) peer.addTrack(track, stream);
    const channel = session.channel = peer.createDataChannel('oai-events');
    channel.onopen = () => { if (session === realtimeVoice) realtimeStatus('Live · Listening'); };
    channel.onmessage = event => { try { receiveRealtimeEvent(session, JSON.parse(event.data)); } catch (error) { console.error(error); } };
    peer.onconnectionstatechange = () => { if (['failed', 'closed'].includes(peer.connectionState) && session === realtimeVoice) stopRealtimeVoice('Live voice disconnected.'); };
    await peer.setLocalDescription(await peer.createOffer());
    const answer = await window.fluffy.connectRealtimeVoice(peer.localDescription.sdp, navigator.language || '');
    if (session !== realtimeVoice) return;
    await peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
  } catch (error) {
    if (session === realtimeVoice) stopRealtimeVoice(error.name === 'NotAllowedError' ? 'Allow microphone access to use live voice.' : error.message || 'Live voice could not start.');
  }
}
if (typeof window !== 'undefined') window.fluffy?.onVoiceShutdown?.(() => stopRealtimeVoice());
