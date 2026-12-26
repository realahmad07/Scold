'use strict';
// Lets a person take over: Escape twice stops everything, and using the mouse
// or keyboard while Scold controls the foreground pauses it.
function createInputGuard({ spawnHelper, onStop, enabled = () => true, now = Date.now, graceMs = 250, idleMs = 4000 }) {
  let child = null, idle = null, available = null;
  const holders = new Set(), watchers = new Set();
  function receive(line) {
    if (line === 'ready') available = true;
    else if (line === 'escape-twice') onStop();
    else if (line === 'user') for (const item of [...watchers]) if (now() - item.since >= graceMs) { watchers.delete(item); item.callback(); }
  }
  function start() {
    clearTimeout(idle); idle = null;
    if (child || available === false) return;
    let spawned;
    try { spawned = spawnHelper(); } catch { spawned = null; }
    if (!spawned) { available = false; return; }
    child = spawned;
    let pending = '';
    spawned.stdout.setEncoding('utf8');
    spawned.stdout.on('data', chunk => {
      const lines = (pending + chunk).split(/\r?\n/); pending = lines.pop().slice(-200);
      if (child === spawned) lines.forEach(receive);
    });
    spawned.stdin?.on('error', () => {});
    spawned.once('error', () => { if (child === spawned) { child = null; available = false; } });
    spawned.once('exit', code => { if (child === spawned) { child = null; if (code) available = false; } });
  }
  function stop() { clearTimeout(idle); idle = null; const old = child; child = null; old?.kill(); }
  function hold(id) { holders.add(id); start(); }
  function release(id) {
    holders.delete(id);
    // Consecutive steps reuse the running helper instead of starting one each time.
    if (!holders.size && child && !idle) { idle = setTimeout(() => { idle = null; if (!holders.size) stop(); }, idleMs); idle.unref?.(); }
  }
  function watchTakeover(callback) {
    if (!enabled()) return () => {};
    const item = { callback, since: now() }, id = Symbol('takeover');
    watchers.add(item); hold(id);
    return () => { watchers.delete(item); release(id); };
  }
  return { hold, release, watchTakeover, stop, status: () => available };
}
module.exports = { createInputGuard };
