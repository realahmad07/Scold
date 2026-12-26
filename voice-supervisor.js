'use strict';

// Restart the local recognizer after a device failure while keeping one session ID.
function createVoiceSupervisor({ spawnVoice, send, schedule = setTimeout, cancel = clearTimeout, now = Date.now }) {
  let current = null;
  function stop(id) {
    if (!current || (id && current.id !== id)) return;
    const session = current; current = null;
    if (session.timer) cancel(session.timer);
    session.child?.kill();
    send(session.owner, { type: 'ended', id: session.id });
  }
  function launch(session) {
    if (current !== session) return;
    let child;
    let pending = '', error = '', fatal = false, finished = false, readyAt = null;
    try { child = spawnVoice(session.language); }
    catch { finish(null, 'Windows speech recognition could not start.'); return; }
    session.child = child;
    function finish(_code, message = '') {
      if (finished || current !== session) return;
      finished = true;
      if (message) error = message;
      session.child = null;
      if (readyAt !== null && now() - readyAt >= 60000) session.attempts = 0;
      if (session.continuous && !fatal && session.attempts < 3) {
        const delay = [500, 1500, 4000][session.attempts++];
        send(session.owner, { type: 'recovering', id: session.id, attempt: session.attempts });
        session.timer = schedule(() => { session.timer = null; launch(session); }, delay);
      } else {
        current = null;
        send(session.owner, error || fatal || session.continuous
          ? { type: 'error', id: session.id, message: error || 'Windows speech recognition stopped. Check the microphone and speech language.' }
          : { type: 'ended', id: session.id });
      }
    }
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (current !== session || session.child !== child) return;
      pending += chunk;
      const lines = pending.split(/\r?\n/); pending = lines.pop() || '';
      for (const line of lines) {
        try {
          const data = JSON.parse(line);
          if (data.type === 'ready') readyAt = now();
          if (data.type === 'fatal' || data.type === 'error') {
            error = String(data.message || 'Windows speech recognition stopped.');
            if (data.type === 'fatal') fatal = true;
          } else send(session.owner, { ...data, id: session.id });
        } catch {}
      }
      if (pending.length > 65536) pending = '';
    });
    child.stderr?.resume();
    child.once('error', () => finish(null, 'Windows speech recognition could not start.'));
    child.once('close', code => finish(code));
  }
  function start({ id, language, continuous, owner }) {
    stop();
    const session = { id, language, continuous: continuous === true, owner, attempts: 0, child: null, timer: null };
    current = session; launch(session);
    return { id };
  }
  return { start, stop };
}

module.exports = { createVoiceSupervisor };
