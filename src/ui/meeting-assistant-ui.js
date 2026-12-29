// The "Meeting" button: send Scold to a call, follow what is said, step in or leave.
if (typeof document !== 'undefined' && document.querySelector('#attend-dialog')) {
  const box = name => document.querySelector('#attend-' + name);
  const note = text => { box('note').textContent = text; };
  const guarded = work => async event => { event?.preventDefault?.(); try { await work(event); } catch (error) { note(error.message || 'That did not work.'); } };
  const live = state => !['idle', 'ended', 'failed'].includes(state);
  let meetingId = '', meetingTitle = '', shownLines = '', openQuestions = 0, noteText = '', again = '', lastId = '';
  const time = at => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const showNotes = notes => {
    box('finished').hidden = !notes; if (!notes) return;
    const parts = [['Summary', [notes.summary]], ['Decisions', notes.decisions || []], ['To do', (notes.actions || []).map(item => item.task + (item.owner ? ' (' + item.owner + ')' : '') + (item.due ? ', ' + item.due : ''))], ['Follow-up', [notes.followUp]]].map(([name, lines]) => [name, lines.filter(Boolean)]).filter(([, lines]) => lines.length);
    noteText = parts.map(([name, lines]) => name + '\n' + lines.join('\n')).join('\n\n');
    box('notes').replaceChildren(...parts.flatMap(([name, lines]) => { const head = document.createElement('h4'); head.textContent = name; return [head, ...lines.map(line => { const text = document.createElement('p'); text.textContent = line; return text; })]; }));
  };
  // One field per open question, so the user can answer while the call goes on.
  const question = (entry, inCall) => {
    const item = document.createElement('li'), text = document.createElement('p'); text.textContent = entry.text; item.append(text);
    if (!inCall || !entry.id) return item;
    const form = document.createElement('form'), field = document.createElement('input'), send = document.createElement('button');
    field.maxLength = 600; field.placeholder = 'Your answer'; field.setAttribute('aria-label', 'Answer: ' + entry.text); send.type = 'submit'; send.textContent = 'Say it'; form.append(field, send); item.append(form);
    form.onsubmit = guarded(async () => { send.disabled = true; try { note('Scold is passing on your answer…'); await window.fluffy.meetingAssistant('answer', { id: entry.id, text: field.value }); note('Scold told them.'); } finally { send.disabled = false; } });
    return item;
  };
  const showSession = session => {
    const busy = live(session.state); globalThis.scoldInMeeting = busy; lastId = session.id;
    box('form').hidden = busy; box('live').hidden = !busy && !session.lines.length;
    box('state').textContent = session.message || ''; box('controls').hidden = !busy; box('say-form').hidden = session.state !== 'in-call';
    box('mute').textContent = session.muted ? 'Let Scold answer' : 'Only listen'; box('mute').setAttribute('aria-pressed', String(!!session.muted));
    const ears = session.speaking ? ['ok', 'Scold is speaking.'] : session.thinking ? ['ok', 'Scold is thinking about an answer…'] : { none: ['fix', 'No sound from the call has reached Scold yet. Ask the others to unmute and say something.'], quiet: ['new', 'Listening. Nobody is speaking right now.'],
      sound: ['ok', 'Hearing someone speak…'], writing: ['ok', 'Writing down what was said…'], trouble: ['fix', 'Scold hears the call but cannot turn it into text: ' + session.trouble] }[session.ears];
    box('ears').hidden = !ears; if (ears) { box('ears').dataset.state = ears[0]; box('ears').textContent = ears[1]; }
    document.querySelector('#attend-open').classList.toggle('in-meeting', busy);
    showNotes(busy ? null : session.notes);
    if (session.notes && !busy) { box('form').hidden = again !== session.id; box('unwritten').hidden = true; }
    if (session.passOn.length > openQuestions && busy && typeof setAgentMood === 'function') setAgentMood('waiting', 'The meeting has a question for you');
    openQuestions = session.passOn.length;
    const key = JSON.stringify([session.id, session.state, session.lines.length, session.lines.at(-1)?.at, session.passOn.map(entry => entry.id)]);
    if (key === shownLines) return;
    shownLines = key;
    // Reading back must not be interrupted by every new line.
    const list = box('lines'), follow = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    const row = (who, text, at) => { const item = document.createElement('li'), name = document.createElement('strong'); item.className = 'said-by-' + who; name.textContent = { scold: 'Scold', meeting: 'Meeting', note: 'Note', user: 'You' }[who] + ': '; const when = document.createElement('time'); when.textContent = time(at); item.append(when, name, text); return item; };
    box('lines').replaceChildren(...session.lines.map(line => row(line.who, line.text, line.at)));
    if (follow) box('lines').scrollTop = box('lines').scrollHeight;
    // A half-typed answer survives when another question arrives.
    const old = new Map([...box('questions').children].map(item => [item.dataset.id, item])), inCall = session.state === 'in-call';
    box('questions').replaceChildren(...session.passOn.map(entry => { const kept = old.get(entry.id); if (kept && !!kept.querySelector('form') === inCall) return kept; const item = question(entry, inCall); item.dataset.id = entry.id; return item; }));
    box('waiting').hidden = !session.passOn.length;
  };
  const refresh = async (values = {}) => {
    const setup = await window.fluffy.meetingAssistant('setup');
    for (const name of ['user', 'others', 'brief']) if (!box(name).value) box(name).value = setup[name];
    if (!box('user').value) box('user').value = (await window.fluffy.getSettings()).userName || '';
    box('answers').value = setup.answers;
    if (values.link) box('link').value = values.link;
    if (values.brief) box('brief').value = values.brief;
    box('hears').textContent = setup.destination.hears || 'the speech service you choose in Settings'; box('thinks').textContent = setup.destination.thinks;
    if (!setup.destination.hears) note('Scold needs a Gemini or Groq key to hear a meeting. Add one in Settings first.');
    box('consent').checked = setup.agreed; showSession(setup.session);
    box('unwritten').hidden = !setup.unwritten; box('unwritten').querySelector('p').textContent = setup.unwritten ? 'The notes of “' + setup.unwritten + '” were not written yet. What was said is saved on this PC.' : '';
    return setup;
  };
  const openAttend = async (values = {}) => {
    meetingId = values.meetingId || ''; meetingTitle = values.title || ''; note(meetingId ? 'Ready for “' + meetingTitle + '”.' : '');
    box('link-row').hidden = !!meetingId;
    if (!box('dialog').open) box('dialog').showModal();
    return refresh(values);
  };
  const join = async () => {
    if (!box('consent').checked) throw new Error('Tick the box about how the meeting is processed first.');
    note(''); box('summary').hidden = true;
    showSession(await window.fluffy.meetingAssistant('join', { link: box('link').value.trim(), meetingId, title: meetingTitle, user: box('user').value.trim(), others: box('others').value.trim(), brief: box('brief').value.trim(), answers: box('answers').value, consent: true }));
  };
  // Used by a chat or voice request. It joins at once only after the user has agreed before.
  globalThis.attendMeeting = async ({ link = '', brief = '' } = {}) => {
    if (!link) { const { meetings = [] } = await window.fluffy.meetings('status').catch(() => ({})); const due = meetings.find(item => item.joinAvailable); if (due) { meetingId = due.id; meetingTitle = due.title; } else { await openAttend({ brief }); return { joined: false, needs: 'Paste the meeting link in the Meeting window. No calendar meeting is starting now.' }; } }
    const chosen = { link, brief, meetingId: link ? '' : meetingId, title: link ? '' : meetingTitle }, setup = await openAttend(chosen);
    if (!setup.agreed || !setup.user) return { joined: false, needs: 'Check your name and the notice in the Meeting window, then press Join for me.' };
    // Notes may be left from another meeting or worded by the model, so the user sees them first.
    if (box('brief').value.trim()) return { joined: false, needs: 'Check what Scold may tell people in the Meeting window, then press Join for me.' };
    await join();
    return { joined: false, started: true, message: 'Scold is joining. The Meeting window shows when it is in.' };
  };
  globalThis.openAttendDialog = openAttend;
  document.querySelector('#attend-open').onclick = guarded(() => openAttend());
  box('ready').addEventListener('toggle', guarded(async () => {
    if (!box('ready').open) return;
    const item = (state, text) => { const line = document.createElement('li'); line.dataset.state = state; line.textContent = text; return line; };
    box('checks').replaceChildren(item('', 'Checking…'));
    const found = await window.fluffy.meetingAssistant('ready');
    box('checks').replaceChildren(...found.checks.map(check => item(check.state, check.label + ': ' + check.detail)), ...found.trials.map(trial => item(trial.worked.length ? 'ok' : 'new', trial.text)));
  }));
  box('close').onclick = () => box('dialog').close();
  box('form').onsubmit = guarded(join);
  for (const account of ['google', 'microsoft', 'zoom']) box('sign-' + account).onclick = guarded(async () => { note('Opening the sign-in page…'); await window.fluffy.meetingAssistant('sign-in', account); note('Sign in in the window that opened. Scold never sees your password. You only do this once.'); });
  box('leave').onclick = guarded(async () => showSession(await window.fluffy.meetingAssistant('leave')));
  box('mute').onclick = guarded(async () => showSession(await window.fluffy.meetingAssistant('mute', box('mute').getAttribute('aria-pressed') !== 'true')));
  box('say-form').onsubmit = guarded(async () => { const text = box('say').value; box('say').value = ''; note(''); await window.fluffy.meetingAssistant('say', text); });
  box('catch').onclick = guarded(async () => {
    box('catch').disabled = true; box('summary').hidden = false; box('summary').textContent = 'Reading what was said…';
    try { box('summary').textContent = await window.fluffy.meetingAssistant('catch-up') || 'Nothing to sum up yet.'; }
    catch (error) { box('summary').hidden = true; throw error; } finally { box('catch').disabled = false; }
  });
  box('write').onclick = guarded(async () => { box('write').disabled = true; note('Writing the notes…'); try { showNotes(await window.fluffy.meetingAssistant('write-notes')); box('unwritten').hidden = true; note('Notes are saved under Meeting notes.'); } finally { box('write').disabled = false; } });
  box('drop').onclick = guarded(async () => { await window.fluffy.meetingAssistant('drop-notes'); box('unwritten').hidden = true; note('Deleted.'); });
  box('again').onclick = () => { again = lastId; box('form').hidden = false; box('finished').hidden = true; box('live').hidden = true; box('link').value = ''; box('link').focus(); };
  box('copy').onclick = guarded(async () => { await window.fluffy.writeClipboard(noteText); note('Notes copied.'); });
  // A failed write-up can be tried again at once, without closing the window.
  let last = '';
  window.fluffy.onMeetingAssistant(session => { showSession(session); if (session.state !== last || /could not be written/.test(session.message || '')) { last = session.state; if (!live(session.state) && !/Writing the notes/.test(session.message || '')) void window.fluffy.meetingAssistant('setup').then(setup => { box('unwritten').hidden = !setup.unwritten || !!setup.session.notes; }).catch(() => {}); } });
  window.fluffy.onOpenMeeting?.(() => { void openAttend().catch(() => {}); });
}
