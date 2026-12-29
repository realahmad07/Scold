'use strict';
// Code that runs inside the meeting's own web page. It hears what the other people say,
// before it reaches the speakers, and gives the page a microphone that only Scold speaks into.
// No sound driver is needed and this computer's real microphone and camera are never opened.
function meetingAudio(label) {
  const home = (() => { try { return window.top.document ? window.top : window; } catch { return window; } })();
  const RATE = 16000;
  if (!home.__scoldMeeting) {
    const report = value => { try { window.scoldMeetingEvent?.(JSON.stringify(value)); } catch {} };
    const RealContext = window.AudioContext, heard = new Map();
    let listener, calls, pages, voice, voiceOut, speaking = null, callAt = 0;
    // Tracks that carry Scold's own voice, copies included, so it never listens to itself.
    const own = new WeakSet(), copy = MediaStreamTrack.prototype.clone, copyAll = MediaStream.prototype.clone;
    MediaStreamTrack.prototype.clone = function () { const made = copy.call(this); if (own.has(this)) own.add(made); return made; };
    MediaStream.prototype.clone = function () { const made = copyAll.call(this); if (this.getAudioTracks().some(track => own.has(track))) made.getAudioTracks().forEach(track => own.add(track)); return made; };
    const loud = samples => { let sum = 0; for (const value of samples) sum += value * value; return Math.sqrt(sum / samples.length) > 0.0005; };
    const ready = () => {
      if (listener) return;
      listener = new RealContext({ sampleRate: RATE }); listener.__scold = true;
      calls = listener.createGain(); pages = listener.createGain();
      for (const bus of [calls, pages]) { bus.channelCount = 1; bus.channelCountMode = 'explicit'; }
      const both = listener.createChannelMerger(2); calls.connect(both, 0, 0); pages.connect(both, 0, 1);
      const reader = listener.createScriptProcessor(2048, 2, 1), silent = listener.createGain(); silent.gain.value = 0;
      reader.onaudioprocess = event => {
        // A call can carry a silent track while its sound is played by the page itself. Whichever speaks is heard, never both at once.
        const call = event.inputBuffer.getChannelData(0), page = event.inputBuffer.getChannelData(1);
        if (loud(call)) callAt = Date.now();
        const input = Date.now() - callAt < 3000 || !loud(page) ? call : page, out = new Int16Array(input.length);
        for (let i = 0; i < input.length; i++) out[i] = Math.max(-1, Math.min(1, input[i])) * 32767;
        const bytes = new Uint8Array(out.buffer); let text = '';
        for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
        report({ type: 'audio', data: btoa(text) });
      };
      both.connect(reader); reader.connect(silent); silent.connect(listener.destination);
    };
    const speaker = () => {
      if (!voice) { voice = new RealContext(); voice.__scold = true; voiceOut = voice.createMediaStreamDestination(); }
      return voiceOut;
    };
    home.__scoldMeeting = {
      hear(stream, kind) {
        if (!stream.getAudioTracks().length || heard.has(stream.getAudioTracks()[0].id) || own.has(stream.getAudioTracks()[0])) return;
        ready(); void listener.resume();
        const track = stream.getAudioTracks()[0], source = listener.createMediaStreamSource(new MediaStream([track]));
        // Chromium only delivers a remote track that some element is playing.
        const player = new Audio(); player.muted = true; player.__scoldPlayer = true; player.srcObject = new MediaStream([track]); void player.play().catch(() => {});
        source.connect(kind === 'call' ? calls : pages); heard.set(track.id, { source, kind, player });
        track.addEventListener('ended', () => { source.disconnect(); heard.delete(track.id); });
        report({ type: 'hearing', kind });
      },
      microphone: () => { const out = speaker(); void voice.resume(); own.add(out.stream.getAudioTracks()[0]); return out.stream.getAudioTracks()[0].clone(); },
      async say(id, data) {
        speaker(); await voice.resume();
        const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0)), sound = await voice.decodeAudioData(bytes.buffer);
        this.hush();
        const source = voice.createBufferSource(); source.buffer = sound; source.connect(voiceOut); speaking = source;
        source.onended = () => { if (speaking === source) speaking = null; report({ type: 'spoken', id }); };
        source.start();
        return sound.duration;
      },
      hush() { const source = speaking; speaking = null; try { source?.stop(); } catch {} return !!source; },
      card() {
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
        const pen = canvas.getContext('2d');
        const draw = () => { pen.fillStyle = '#ece8ff'; pen.fillRect(0, 0, 640, 360); pen.fillStyle = '#3b2f7d'; pen.textAlign = 'center'; pen.font = '600 34px sans-serif'; pen.fillText(label, 320, 175, 600); pen.font = '22px sans-serif'; pen.fillText('AI assistant', 320, 215); };
        draw(); setInterval(draw, 1000);
        return canvas.captureStream(2).getVideoTracks()[0];
      }
    };
  }
  const shared = home.__scoldMeeting;
  if (window.RTCPeerConnection && !window.RTCPeerConnection.__scold) {
    const Real = window.RTCPeerConnection;
    const Wrapped = function (...args) {
      const connection = new Real(...args);
      connection.addEventListener('track', event => { if (event.track.kind === 'audio') shared.hear(new MediaStream([event.track]), 'call'); });
      return connection;
    };
    Wrapped.prototype = Real.prototype; Object.setPrototypeOf(Wrapped, Real); Wrapped.__scold = true;
    window.RTCPeerConnection = Wrapped;
    if (window.webkitRTCPeerConnection) window.webkitRTCPeerConnection = Wrapped;
  }
  // Some pages play the others through a sound element that no call track leads to.
  const plays = window.HTMLMediaElement && Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject');
  if (plays?.set && !HTMLMediaElement.prototype.__scold) {
    HTMLMediaElement.prototype.__scold = true;
    Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', { ...plays, set(stream) {
      plays.set.call(this, stream);
      if (!this.__scoldPlayer && stream instanceof MediaStream) for (const track of stream.getAudioTracks()) shared.hear(new MediaStream([track]), 'page');
    } });
  }
  if (window.AudioNode && !AudioNode.prototype.__scold) {
    const connect = AudioNode.prototype.connect, taps = new WeakMap();
    AudioNode.prototype.__scold = true;
    AudioNode.prototype.connect = function (target, ...rest) {
      const result = connect.call(this, target, ...rest);
      if (target instanceof AudioDestinationNode && this.context instanceof AudioContext && !this.context.__scold) {
        let tap = taps.get(this.context);
        if (!tap) { tap = this.context.createMediaStreamDestination(); taps.set(this.context, tap); }
        connect.call(this, tap); shared.hear(tap.stream, 'page');
      }
      return result;
    };
  }
  if (window.MediaDevices && !MediaDevices.prototype.__scold) {
    const list = MediaDevices.prototype.enumerateDevices;
    MediaDevices.prototype.__scold = true;
    MediaDevices.prototype.getUserMedia = async constraints => new MediaStream([
      ...(constraints?.audio ? [shared.microphone()] : []), ...(constraints?.video ? [shared.card()] : [])]);
    MediaDevices.prototype.enumerateDevices = async function () {
      const devices = (await list.call(this).catch(() => [])).filter(item => item.kind === 'audiooutput');
      const device = (kind, name) => ({ deviceId: 'scold-' + kind, groupId: 'scold', kind, label: name, toJSON() { return { ...this }; } });
      return [device('audioinput', 'Scold voice'), device('videoinput', 'Scold picture'), ...devices];
    };
  }
}
// What a person could see and press right now. Meeting pages may sit inside a frame.
function meetingSnapshot() {
  const pages = [document];
  for (const frame of document.querySelectorAll('iframe')) { try { if (frame.contentDocument?.body) pages.push(frame.contentDocument); } catch {} }
  const controls = window.__scoldControls = [], list = [];
  for (const page of pages) for (const node of page.querySelectorAll('button,[role="button"],[role="switch"],a[href],input')) {
    const box = node.getBoundingClientRect(), style = page.defaultView.getComputedStyle(node);
    if (box.width < 2 || box.height < 2 || style.visibility === 'hidden' || style.display === 'none') continue;
    if (controls.length >= 150) break;
    const name = node.getAttribute('aria-label') || node.innerText || node.placeholder || node.title || page.querySelector('label[for="' + CSS.escape(node.id || ' ') + '"]')?.innerText || '';
    controls.push(node);
    list.push({ name: name.replace(/\s+/g, ' ').trim().slice(0, 100), id: String(node.id || '').slice(0, 80), tid: String(node.dataset?.tid || '').slice(0, 80),
      field: node.tagName === 'INPUT' && !/button|submit|checkbox|radio/.test(node.type), value: node.tagName === 'INPUT' && node.type !== 'password' ? String(node.value).slice(0, 100) : '',
      password: node.type === 'password' && !!node.value, disabled: node.disabled === true || node.getAttribute('aria-disabled') === 'true',
      on: node.getAttribute('aria-checked') === 'true' || node.getAttribute('aria-pressed') === 'true' });
  }
  return { url: location.href, text: pages.map(page => page.body?.innerText || '').join('\n').replace(/\s+/g, ' ').slice(0, 4000), controls: list };
}
function meetingAct(index, value) {
  const node = window.__scoldControls?.[index];
  if (!node?.isConnected) return false;
  if (value == null) { node.click(); return true; }
  const view = node.ownerDocument.defaultView;
  node.focus(); Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, 'value').set.call(node, value);
  node.dispatchEvent(new view.Event('input', { bubbles: true })); node.dispatchEvent(new view.Event('change', { bubbles: true }));
  return true;
}
module.exports = { meetingAudio, meetingSnapshot, meetingAct };
