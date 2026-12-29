'use strict';
// Attends one meeting at a time in Scold's own browser window: joins, introduces itself,
// writes down what is said, answers questions, and leaves notes behind.
const { randomUUID } = require('node:crypto');
const { createSegmenter } = require('../voice/voice-segments');
const { browserAddress, nextMove, unmuteControl, leaveControl } = require('./meeting-join');
const { addressed, isQuestion, isEcho, introduction, decideReply, commandFor } = require('./meeting-brain');
const RATE = 16000, FRAME = 512;
function wavFile(samples) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + samples.length * 2, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.length);
}
const joinAudio = list => { const all = new Float32Array(list.reduce((sum, item) => sum + item.length, 0)); let at = 0; for (const item of list) { all.set(item, at); at += item.length; } return all; };
const finished = new Set(['ended', 'failed', 'idle']);
const helpText = {
  'sign-in': 'This meeting asks for an account. Sign in yourself in the meeting window. Scold continues when you are in.',
  passcode: 'This meeting needs a passcode. Type it in the meeting window.',
  waiting: 'Waiting for the host to let Scold in.', denied: 'The meeting did not let Scold in.', reconnecting: 'The connection dropped. Joining again…', opening: 'Opening the meeting…', joining: 'Joining…'
};
function createMeetingAssistant({ openPage, transcribe, speech, reply = decideReply, model, makeNotes, summarize, keep = () => {}, onQuestion = () => {}, onUpdate = () => {}, now = Date.now,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)), pollMs = 1000, joinMinutes = 10, quietMinutes = 25, maxHours = 4, keepEveryMs = 10000, lostLooks = 20, politeMs = 500 }) {
  let current = null;
  // Shown to the user, so silence is never a riddle: is there sound, and is it being written down?
  const earsOf = item => item.state !== 'in-call' ? '' : item.trouble ? 'trouble' : !item.hearing ? 'none' : now() - item.soundAt < 1500 ? 'sound' : item.writing ? 'writing' : 'quiet';
  const listen = item => { const ears = earsOf(item); if (ears !== item.ears) { item.ears = ears; tell(); } };
  const view = item => item ? { id: item.id, state: item.state, message: item.message, provider: item.provider, title: item.title, muted: item.muted, startedAt: item.startedAt,
    lines: item.lines.slice(-80), passOn: item.passOn.filter(entry => !entry.answered).slice(-30), noteId: item.noteId || '', notes: item.notes || null, hearing: item.hearing, ears: earsOf(item), trouble: item.trouble, thinking: !!item.thinking, speaking: !!item.saying } : { state: 'idle', message: '', lines: [], passOn: [] };
  const status = () => view(current);
  const tell = () => onUpdate(status());
  const set = (item, state, message = '') => { if (item.state === state && item.message === message) return; item.state = state; item.message = message; tell(); };
  const add = (item, who, text) => { item.lines.push({ at: now(), who, text }); if (item.lines.length > 4000) item.lines.shift(); store(item); tell(); };
  const spokenLines = item => item.lines.filter(line => line.who !== 'note').map(line => (line.who === 'scold' ? 'Scold (AI assistant for ' + item.user + '): ' : line.who === 'user' ? 'Private note from ' + item.user + ', not said aloud: ' : 'Participant: ') + line.text);
  const open = item => item.passOn.filter(entry => !entry.answered).map(entry => entry.text);
  // The words are kept on this PC during the call, so a crash or a failed request does not lose them.
  function store(item, force = false) {
    if (!force && now() - (item.keptAt || 0) < keepEveryMs) return;
    if (!item.lines.some(line => line.who === 'meeting')) return;
    item.keptAt = now(); keep({ title: item.title, user: item.user, transcript: spokenLines(item).join('\n'), passOn: open(item) });
  }
  const ask = (item, text) => { if (!text || item.passOn.some(entry => entry.text === text)) return; item.passOn.push({ id: randomUUID(), at: now(), text }); store(item, true); tell(); onQuestion(text); };

  function hear(item, event) {
    if (event.type === 'hearing') { item.hearing = true; tell(); return; }
    if (event.type === 'spoken') { if (item.saying?.id === event.id) item.saying.done(true); return; }
    if (event.type !== 'audio' || item.state !== 'in-call') return;
    const bytes = Buffer.from(String(event.data || ''), 'base64'), samples = new Float32Array(item.rest.length + (bytes.length >> 1));
    samples.set(item.rest); for (let i = 0; i + 1 < bytes.length; i += 2) samples[item.rest.length + (i >> 1)] = bytes.readInt16LE(i) / 32768;
    let at = 0;
    for (; at + FRAME <= samples.length; at += FRAME) {
      const result = item.segments.feed(samples.slice(at, at + FRAME));
      if (item.segments.talking) item.soundAt = now();
      item.talkMs = item.segments.talking ? item.talkMs + FRAME / RATE * 1000 : 0;
      // Someone started talking over the assistant: stop and listen.
      if (item.saying && !item.saying.intro && item.talkMs > 900) { item.saying.done(false); void item.page.hush().catch(() => {}); }
      if (result.phrase) { item.waiting.push(result.phrase.samples); void drain(item); }
    }
    item.rest = samples.slice(at); listen(item);
  }
  // Phrases that arrive while one is being written down are sent together, so a lively
  // conversation needs few requests.
  async function drain(item) {
    if (item.writing) return;
    item.writing = true;
    try {
      while (item.waiting.length && item.state === 'in-call') {
        const batch = []; let length = 0;
        while (item.waiting.length && (!batch.length || length + item.waiting[0].length < RATE * 28)) { length += item.waiting[0].length; batch.push(item.waiting.shift()); }
        let text = '';
        try { text = (await transcribe(wavFile(joinAudio(batch)), item.abort.signal, ['Scold', item.user.split(' ')[0], ...item.others.split(',')])).text; item.deaf = 0; item.trouble = ''; }
        catch (error) {
          if (item.abort.signal.aborted) return;
          item.trouble = String(error.message).slice(0, 160); tell();
          if (++item.deaf <= 2) { item.waiting.unshift(joinAudio(batch).slice(-RATE * 28)); await wait(4000 * item.deaf); continue; }
          item.lines.push({ at: now(), who: 'note', text: 'Part of the meeting could not be written down: ' + String(error.message).slice(0, 160) }); item.deaf = 0; tell();
        }
        if (!text || item.said.some(own => now() - own.at < 60000 && isEcho(text, own.text))) continue;
        item.lastHeard = now(); add(item, 'meeting', text);
        void consider(item, text);
      }
    } finally { item.writing = false; listen(item); }
  }
  async function consider(item, text) {
    if (finished.has(item.state)) return;
    const order = commandFor(text);
    if (order === 'leave') {
      item.orderedOut = true;
      if (!item.saying) await say(item, 'Okay, I’m leaving. Goodbye.').catch(() => {});
      return await leaveNow(item, 'ended', 'Someone in the meeting asked Scold to leave.');
    }
    if (order === 'quiet' || order === 'talk' && item.mutedBy === 'meeting') {
      item.muted = order === 'quiet'; item.mutedBy = item.muted ? 'meeting' : '';
      if (item.muted && item.saying && !item.saying.intro) { item.saying.done(false); void item.page.hush().catch(() => {}); }
      add(item, 'note', item.muted ? 'Someone in the meeting asked Scold to be quiet. It only listens now.' : 'Someone in the meeting asked Scold to speak again.'); return;
    }
    // The words are in the transcript already, so this only confirms it, without waiting for a model.
    if (order === 'note' && !/\?\s*$/.test(text)) { if (!item.muted && !item.saying) await say(item, 'Noted.').catch(() => {}); return; }
    const call = addressed(text, { user: item.user, others: item.others });
    // Straight after an answer, a follow-up question often leaves the name out.
    const followUp = call === 'no' && item.answeredAt && now() - item.answeredAt < 20000 && /\?\s*$/.test(text);
    if (call === 'no' && !followUp) {
      if (item.answers === 'named' || !isQuestion(text) || item.holding) return;
      // Nobody was named. Let the speaker finish, and let somebody else answer first.
      const line = item.lines.at(-1), asked = now(); item.holding = true;
      try { for (let i = 0; i < 20; i++) { await wait(politeMs); if (!item.segments.talking && !item.waiting.length && !item.writing) break; } }
      finally { item.holding = false; }
      if (item.state !== 'in-call' || item.answeredAt >= asked) return;
      text = item.lines.slice(item.lines.lastIndexOf(line)).filter(entry => entry.who === 'meeting').map(entry => entry.text).join(' ').slice(-1200) || text;
    }
    if (item.thinking) { item.next = text; return; }
    item.thinking = true; tell();
    try {
      const { settings, key } = await model();
      const result = await reply(settings, key, { user: item.user, brief: item.brief, heard: text, certain: call === 'yes', open: call === 'no',
        recent: item.lines.slice(-400, -1).filter(line => !['note', 'user'].includes(line.who)).map(line => (line.who === 'scold' ? 'Scold: ' : 'Someone: ') + line.text) }, item.abort.signal);
      // While it only listens, a question for the user still reaches the user.
      ask(item, result.passOn || (item.muted && result.answer ? text.slice(0, 400) : ''));
      for (let i = 0; i < 200 && item.saying && !item.muted; i++) await wait(100);
      if (result.answer && !item.muted) { await say(item, result.say); item.answeredAt = now(); }
    } catch (error) { if (!item.abort.signal.aborted) { ask(item, text.slice(0, 400)); add(item, 'note', 'Scold could not answer: ' + String(error.message).slice(0, 160));
      // Silence would look as if nobody had listened.
      if (!item.muted && !item.saying && now() - item.sorryAt > 60000) { item.sorryAt = now(); await say(item, 'Sorry, I can’t answer that right now. I’ll pass it on to ' + item.user.split(' ')[0] + '.').catch(() => {}); } } }
    finally { item.thinking = false; tell(); const next = item.next; item.next = ''; if (next) void consider(item, next); }
  }
  async function say(item, text, intro = false) {
    const sound = await speech(text);
    if (item.state !== 'in-call') return false;
    const page = await item.page.look(), closed = unmuteControl(page);
    if (closed >= 0) { await item.page.act(closed); await wait(400); }
    const id = randomUUID(); let settle;
    const over = new Promise(resolve => { settle = resolve; });
    item.saying = { id, intro, done: settle }; item.said = [...item.said.slice(-4), { at: now(), text }]; add(item, 'scold', text);
    try {
      const seconds = await item.page.say(id, Buffer.from(sound).toString('base64'));
      return await Promise.race([over, wait((Number(seconds) || 10) * 1000 + 3000).then(() => true)]);
    } finally { item.saying = null; tell(); }
  }
  async function finish(item, state, message) {
    if (finished.has(item.state)) return;
    set(item, state, message); item.abort.abort(); item.saying?.done(false);
    await item.page?.close().catch(() => {});
    if (!item.lines.some(line => line.who === 'meeting')) return;
    store(item, true);
    set(item, state, message + ' Writing the notes…');
    try {
      const note = await makeNotes({ title: item.title, transcript: spokenLines(item).join('\n'), passOn: open(item) });
      keep(null);
      item.noteId = note?.id || ''; item.notes = note?.summary ? { summary: note.summary, decisions: note.decisions || [], actions: note.actions || [], followUp: note.followUp || '' } : null; set(item, state, message + ' Notes are saved under Meeting notes.');
    } catch (error) { set(item, state, message + ' Notes could not be written: ' + String(error.message).slice(0, 160) + ' What was said is kept on this PC. Press Write the notes to try again.'); }
  }
  async function attend(item) {
    try {
      item.page = await openPage({ url: item.url, label: item.shownName, onEvent: event => hear(item, event) });
      const deadline = () => item.joinedAt || now() - item.startedAt < joinMinutes * 60000;
      let missing = 0;
      while (!finished.has(item.state)) {
        if (item.state === 'leaving') return;
        let page;
        try { page = await item.page.look(); missing = 0; }
        catch { if (++missing > 5) return await finish(item, 'ended', item.joinedAt ? 'The meeting window was closed.' : 'The meeting window was closed before Scold joined.'); await wait(pollMs); continue; }
        if (finished.has(item.state) || item.state === 'leaving') return;
        const next = nextMove(page, { provider: item.provider, name: item.shownName, done: item.done });
        if (next.move) { item.done.set(next.move.key, (item.done.get(next.move.key) || 0) + 1); await item.page.act(next.move.index, next.move.value); }
        if (next.state === 'in-call') {
          item.lost = 0; listen(item);
          if (!item.joinedAt || item.returnBy) {
            const back = !!item.returnBy; item.returnBy = 0;
            item.joinedAt ||= now(); item.lastHeard = now(); set(item, 'in-call', 'In the meeting.'); if (back) add(item, 'note', 'The connection dropped and Scold joined again. Some words may be missing.');
            // People must know who is listening. Without the introduction Scold does not stay.
            void say(item, introduction(item.user, item.answers !== 'named'), true).then(ok => { if (ok) { item.introduced = true; } })
              .catch(error => leaveNow(item, 'failed', 'Scold left because it could not introduce itself: ' + String(error.message).slice(0, 160)));
          }
        } else if (['ended', 'denied'].includes(next.state)) return await finish(item, next.state === 'denied' ? 'failed' : 'ended', next.state === 'denied' ? helpText.denied : 'The meeting ended.');
        else if (item.returnBy) { if (now() > item.returnBy) return await finish(item, 'ended', 'The connection dropped and Scold could not get back in.'); }
        else if (item.joinedAt) {
          if (++item.lost > lostLooks) {
            // Neither in the call nor told that it ended: the connection broke. Join again, twice at most.
            if (item.returns >= 2) return await finish(item, 'ended', 'The meeting ended.');
            item.returns++; item.lost = 0; item.returnBy = now() + 3 * 60000; item.done = new Map(); item.saying?.done(false); set(item, 'reconnecting', helpText.reconnecting);
            const before = item.page; item.page = await openPage({ url: item.url, label: item.shownName, onEvent: event => hear(item, event) }); await before.close().catch(() => {});
            if (finished.has(item.state) || item.state === 'leaving') { await item.page.close().catch(() => {}); return; }
          }
        }
        else set(item, next.state, helpText[next.state]);
        if (!deadline()) return await leaveNow(item, 'failed', 'Scold could not get into the meeting within ' + joinMinutes + ' minutes.');
        if (item.joinedAt && now() - item.lastHeard > quietMinutes * 60000) return await leaveNow(item, 'ended', 'Scold left because nobody had spoken for ' + quietMinutes + ' minutes.');
        if (item.joinedAt && now() - item.joinedAt > maxHours * 3600000) return await leaveNow(item, 'ended', 'Scold left after ' + maxHours + ' hours.');
        await wait(pollMs);
      }
    } catch (error) { await finish(item, 'failed', String(error.message || error).slice(0, 300)); }
  }
  async function leaveNow(item, state = 'ended', message = 'Scold left the meeting.') {
    if (finished.has(item.state) || item.state === 'leaving') return;
    set(item, 'leaving', 'Leaving…');
    try { const at = leaveControl(await item.page.look(), item.provider); if (at >= 0) { await item.page.act(at); await wait(500); } } catch {}
    await finish(item, state, message);
  }
  return {
    status,
    async join({ link, user, others = '', brief = '', title = '', answers = 'any', consent }) {
      if (consent !== true) throw new Error('Confirm how the meeting is processed first.');
      if (current && !finished.has(current.state)) throw new Error('Scold is already in a meeting. Leave it first.');
      const name = String(user || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (name.length < 2) throw new Error('Enter your name, so people know who Scold is there for.');
      const { provider, url } = browserAddress(link);
      current = { id: randomUUID(), state: 'opening', message: helpText.opening, provider, url, user: name, shownName: ('Scold, AI assistant for ' + name).slice(0, 60), others: String(others).slice(0, 300), brief: String(brief).slice(0, 6000),
        title: String(title || '').trim().slice(0, 160) || 'Meeting on ' + new Date(now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
        startedAt: now(), joinedAt: 0, lastHeard: now(), done: new Map(), lines: [], passOn: [], waiting: [], said: [], rest: new Float32Array(0), segments: createSegmenter({ silenceMs: 700, maxMs: 24000 }),
        answers: answers === 'named' ? 'named' : 'any', soundAt: 0, ears: '', trouble: '', holding: false, answeredAt: 0, sorryAt: -Infinity, talkMs: 0, deaf: 0, lost: 0, returns: 0, returnBy: 0, mutedBy: '', muted: false, hearing: false, abort: new AbortController() };
      tell(); void attend(current);
      return status();
    },
    mute(on) { if (current) { current.muted = on === true; current.mutedBy = current.muted ? 'user' : ''; if (current.muted && current.saying && !current.saying.intro) { current.saying.done(false); void current.page.hush().catch(() => {}); } tell(); } return status(); },
    async say(text) {
      if (current?.state !== 'in-call') throw new Error('Scold is not in a meeting.');
      if (current.saying) throw new Error('Scold is already speaking.');
      const words = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
      if (!words) throw new Error('Type what Scold should say.');
      // The user's own words, marked as theirs because an assistant's voice is speaking.
      await say(current, 'A message from ' + current.user + ': ' + words); return status();
    },
    // The user's own answer to a question that was passed on.
    async answer({ id, text } = {}) {
      const entry = current?.passOn.find(item => item.id === id), words = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
      if (!entry) throw new Error('This question is no longer open.');
      if (!words) throw new Error('Type your answer first.');
      if (current.state !== 'in-call') throw new Error('Scold is not in a meeting.');
      if (current.saying) throw new Error('Scold is already speaking.');
      const item = current, said = await say(item, 'About the question “' + entry.text.slice(0, 140) + '”, ' + item.user + ' answers: ' + words);
      if (said) { entry.answered = true; store(item, true); tell(); }
      return status();
    },
    // A private note by the user. It goes into the notes and is never spoken or used in an answer.
    mark(text) {
      if (current?.state !== 'in-call') throw new Error('Scold is not in a meeting.');
      const words = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
      if (!words) throw new Error('Say what to note.');
      add(current, 'user', words); return status();
    },
    async catchUp() {
      if (!current?.lines.some(line => line.who === 'meeting')) throw new Error('Nothing has been said yet.');
      const { settings, key } = await model();
      return summarize(settings, key, { user: current.user, lines: spokenLines(current) });
    },
    async leave() { if (current) await leaveNow(current); return status(); }
  };
}
module.exports = { createMeetingAssistant, wavFile };
