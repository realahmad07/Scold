'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { browserAddress, nextMove } = require('../src/meetings/meeting-join');
const { addressed, isQuestion, safeReply, isEcho, decideReply } = require('../src/meetings/meeting-brain');
const { createMeetingAssistant, wavFile } = require('../src/meetings/meeting-assistant');
const { writeNotes, createSpeech } = require('../src/meetings/meeting-service');
const button = (name, more = {}) => ({ name, id: '', tid: '', field: false, value: '', ...more }), field = (name, more = {}) => button(name, { field: true, ...more });
const page = (url, text, ...controls) => ({ url, text, controls });
const settle = () => new Promise(resolve => setTimeout(resolve, 15));

test('meeting links open in the browser and other links are refused', () => {
  assert.equal(browserAddress('https://meet.google.com/abc-defg-hij').url, 'https://meet.google.com/abc-defg-hij?hl=en');
  assert.equal(browserAddress('https://us02web.zoom.us/j/81234567890?pwd=a.1').url, 'https://app.zoom.us/wc/81234567890/join?pwd=a.1');
  assert.equal(browserAddress('https://teams.microsoft.com/l/meetup-join/x/0').provider, 'teams');
  for (const link of ['', 'https://meet.google.com.evil.example/abc-defg-hij', 'http://meet.google.com/abc-defg-hij', 'https://zoom.us/my/room']) assert.throws(() => browserAddress(link));
});

test('each service is joined step by step and pressed only a few times', () => {
  const meet = 'https://meet.google.com/abc-defg-hij', options = { provider: 'google-meet', name: 'Scold', done: new Map() };
  assert.equal(nextMove(page(meet, '', button('Turn off camera (ctrl + e)'), field('Your name'), button('Ask to join')), options).move.value, 'Scold');
  assert.equal(nextMove(page(meet, '', button('Turn off camera (ctrl + e)'), field('Your name', { value: 'Scold' }), button('Ask to join')), options).move.index, 0);
  assert.equal(nextMove(page(meet, '', field('Your name', { value: 'Scold' }), button('Ask to join')), options).move.index, 1);
  assert.equal(nextMove(page(meet, '', button('Join now')), { ...options, done: new Map([['press:Join now', 2]]) }).move, undefined);
  assert.equal(nextMove(page(meet, 'Asking to be let in'), options).state, 'waiting');
  assert.equal(nextMove(page(meet, 'In call', button('Leave call')), options).state, 'in-call');
  assert.equal(nextMove(page(meet, 'You left the meeting', button('Rejoin')), options).state, 'ended');
  assert.equal(nextMove(page(meet, 'You can’t join this video call'), options).state, 'denied');
  assert.equal(nextMove(page('https://accounts.google.com/signin', 'Sign in', field('Email or phone')), options).state, 'sign-in');
  const teams = 'https://teams.microsoft.com/v2/', team = { provider: 'teams', name: 'Scold', done: new Map() };
  assert.equal(nextMove(page(teams, '', button('Open app'), button('Whatever', { tid: 'joinOnWeb' })), team).move.index, 1);
  assert.equal(nextMove(page(teams, '', button('', { id: 'hangup-button' })), team).state, 'in-call');
  const zoom = 'https://app.zoom.us/wc/81234567890/join', zoomed = { provider: 'zoom', name: 'Scold', done: new Map() };
  assert.equal(nextMove(page(zoom, '', field('Meeting Passcode', { id: 'input-for-pwd' }), field('Your Name')), zoomed).state, 'passcode');
  assert.equal(nextMove(page(zoom, '', button('Leave'), button('Join Audio by Computer')), zoomed).move.index, 1);
});

test('knows when it is spoken to', () => {
  const who = { user: 'Ahmad Raza', others: 'Boss, AR team' };
  assert.equal(addressed('Scold, when is it ready?', who), 'yes'); assert.equal(addressed('Skold can you hear us', who), 'yes');
  assert.equal(addressed('What does Ahmed think?', who), 'maybe'); assert.equal(addressed('Ask the boss', who), 'maybe');
  assert.equal(addressed('It is cold today, so what', who), 'no');
});

test('never agrees to anything and never claims to be the user', () => {
  for (const text of ['Yes, I agree to that.', 'We’ll accept the price.', 'I promise it is done tomorrow', 'I confirm the order.', 'Consider it approved'])
    assert.match(safeReply(text, 'Ahmad Raza').say, /can’t agree/, text);
  for (const text of ['I can’t agree to that for Ahmad.', 'I’ll confirm that with Ahmad.', 'Ahmad will decide on Friday.', 'I’m Ahmad’s assistant.'])
    assert.equal(safeReply(text, 'Ahmad Raza').changed, false, text);
  assert.match(safeReply('Hello, this is Ahmad.', 'Ahmad Raza').say, /AI assistant for Ahmad Raza/);
  assert.equal(isEcho('Hi, I am Scold an AI assistant here for Ahmad', 'Hi, I’m Scold, an AI assistant here for Ahmad Raza. I’m listening'), true);
  assert.equal(isEcho('Ahmad sent the logo yesterday', 'The report is ready on Thursday'), false);
});

test('a refused promise is passed on to the user', async () => {
  const result = await decideReply({}, '', { user: 'Ahmad', brief: '', recent: [], heard: 'Scold, will you pay 2000?', certain: true }, null, async (_s, _k, instructions, messages) => {
    assert.match(instructions, /never as Ahmad/); assert.match(messages[0].content, /pay 2000/);
    return '{"answer":true,"say":"We accept that.","passOn":""}'; });
  assert.deepEqual(result, { answer: true, say: 'I can’t agree to that for Ahmad. I’ll pass it on.', passOn: 'Scold, will you pay 2000?' });
});

function room({ heard = [], replies = {}, options = {}, onOpen = () => {}, speech = async () => Buffer.alloc(200), notes = async () => ({ id: 'n1' }), transcribe } = {}) {
  let send, screen = page('https://meet.google.com/x', '', button('Leave call')); const spoken = [], pressed = [], queue = [...heard], written = [];
  const assistant = createMeetingAssistant({ politeMs: 1, ...options, pollMs: 1, speech: async text => { const sound = await speech(text); spoken.push(text); return sound; }, model: async () => ({ settings: {}, key: '' }),
    transcribe: transcribe || (async () => ({ text: queue.shift() || '' })), reply: async (_s, _k, { heard: text, recent }) => ({ recent, answer: false, say: '', passOn: '', ...replies[text] }), makeNotes: async note => { written.push(note); return notes(note); },
    openPage: async options => { onOpen(); send = options.onEvent; return { look: async () => { if (!screen) throw Error('closed'); return screen; }, act: async index => { pressed.push(screen.controls[index].name); return true; },
      say: async id => { setTimeout(() => send({ type: 'spoken', id }), 2); return 0.01; }, hush: async () => true, close: async () => {} }; } });
  // A buzzing tone counts as a voice; silence ends the phrase.
  const talk = async () => { const samples = new Float32Array(16000 * 2); for (let i = 0; i < 16000; i++) samples[i] = 0.3 * Math.sign(Math.sin(i * 2 * Math.PI * 150 / 16000)); send({ type: 'audio', data: Buffer.from(wavFile(samples)).subarray(44).toString('base64') }); await settle(); await settle(); };
  return { assistant, spoken, pressed, written, talk, show: value => { screen = value; } };
}
const details = { link: 'https://meet.google.com/abc-defg-hij', user: 'Ahmad Raza', brief: '', consent: true };

test('introduces itself, answers only when asked, and leaves notes with open questions', async () => {
  const it = room({ heard: ['Ahmad sent the logo.', 'Scold, when is the report due?'], replies: { 'Scold, when is the report due?': { answer: true, say: 'On Thursday.', passOn: 'Is Thursday fine?' } } });
  await it.assistant.join(details); await settle();
  assert.match(it.spoken[0], /AI assistant here for Ahmad Raza\. I’m listening/);
  await assert.rejects(it.assistant.join(details), /already in a meeting/);
  await it.talk(); assert.equal(it.spoken.length, 1);
  await it.talk(); assert.equal(it.spoken[1], 'On Thursday.');
  it.show(page('https://meet.google.com/x', 'You left the meeting')); await settle(); await settle();
  assert.equal(it.assistant.status().state, 'ended'); assert.equal(it.assistant.status().noteId, 'n1');
  assert.match(it.written[0].transcript, /Participant: Ahmad sent the logo\.\nParticipant: Scold, when[^\n]+\nScold \(AI assistant for Ahmad Raza\): On Thursday\./); assert.deepEqual(it.written[0].passOn, ['Is Thursday fine?']);
});

test('does not stay when it cannot say who it is', async () => {
  const it = room({ speech: async () => { throw Error('no voice'); } });
  await it.assistant.join(details); await settle(); for (let i = 0; i < 60 && it.assistant.status().state !== 'failed'; i++) await settle();
  assert.equal(it.assistant.status().state, 'failed'); assert.match(it.assistant.status().message, /could not introduce itself/); assert.deepEqual(it.pressed, ['Leave call']);
});

test('only listens when muted and marks the user’s own words', async () => {
  const it = room({ heard: ['Scold, are you there?'], replies: { 'Scold, are you there?': { answer: true, say: 'Yes.' } } });
  await it.assistant.join(details); await settle(); it.assistant.mute(true); await it.talk();
  assert.equal(it.spoken.length, 1); assert.equal(it.assistant.status().lines.at(-1).text, 'Scold, are you there?');
  await it.assistant.say('I agree to the date'); assert.equal(it.spoken[1], 'A message from Ahmad Raza: I agree to the date');
  await it.assistant.leave(); assert.equal(it.assistant.status().state, 'ended');
});

test('needs consent, a name and a real meeting link', async () => {
  const { assistant } = room();
  await assert.rejects(assistant.join({ ...details, consent: false }), /Confirm how/); await assert.rejects(assistant.join({ ...details, user: '' }), /Enter your name/);
  await assert.rejects(assistant.join({ ...details, link: 'https://example.com' }), /full Google Meet/); assert.equal(assistant.status().state, 'idle');
});

test('long meetings are written up in parts', async () => {
  let calls = 0; const settings = { provider: 'gemini', model: 'x' };
  const note = await writeNotes({ settings, key: '', title: 'Plan', transcript: ('Participant: words\n').repeat(3000), passOn: ['Pay 2000?'], request: async () => JSON.stringify({ summary: 'Part ' + ++calls, decisions: ['D' + calls], actions: [], followUp: '' }) });
  assert.equal(calls, 3); assert.match(note.summary, /Part 1\n\nPart 2\n\nPart 3/); assert.equal(note.decisions.length, 3); assert.match(note.followUp, /Waiting for your answer:\n- Pay 2000\?/);
});

test('uses the Windows voice first and Gemini for other scripts', async () => {
  const used = [], keys = { configured: () => true, read: async () => 'k', readAll: async () => ['k'] };
  const speech = createSpeech({ keys, windowsVoice: async () => { used.push('windows'); return Buffer.from('w'); }, request: async () => { used.push('gemini'); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16; rate=24000', data: Buffer.alloc(10).toString('base64') } }] } }] }) }; } });
  await speech('Hello – it’s ready'); const urdu = await speech('رپورٹ تیار ہے'); assert.deepEqual(used, ['windows', 'gemini']); assert.equal(urdu.readUInt32LE(24), 24000);
});

const { commandFor, lastWords } = require('../src/meetings/meeting-brain');
test('anyone can quiet Scold or send it away, but talk about leaving does nothing', () => {
  for (const text of ['Scold, please leave the meeting.', 'Thanks everyone. Please leave now, Scold.', 'Scold, stop recording us', 'Hey Skold, can you leave the call please?']) assert.equal(commandFor(text), 'leave', text);
  for (const text of ['Scold, be quiet please', 'Scold, stop.', 'Okay Scold, stop talking']) assert.equal(commandFor(text), 'quiet', text);
  for (const text of ['Scold, when does Ahmad leave the meeting?', 'Scold, should we stop the campaign?', 'Please leave the budget as it is', 'Scold, can you ask Ahmad to leave feedback?', 'Scold, what did we stop recording?']) assert.equal(commandFor(text), '', text);
  assert.deepEqual(lastWords(['aaaa', 'bb', 'cc'], 6), ['bb', 'cc']);
});
test('leaves when it is asked to, and only listens when it is told to be quiet', async () => {
  const it = room({ heard: ['Scold, be quiet.', 'Scold, can Ahmad come on Friday?', 'Scold, please leave the meeting.'], replies: { 'Scold, can Ahmad come on Friday?': { answer: true, say: 'I will ask.' } } });
  await it.assistant.join(details); await settle(); await it.talk(); assert.equal(it.assistant.status().muted, true);
  await it.talk(); assert.equal(it.spoken.length, 1); assert.equal(it.assistant.status().passOn[0].text, 'Scold, can Ahmad come on Friday?', 'the question still reaches the user');
  await it.talk(); for (let i = 0; i < 100 && it.assistant.status().state !== 'ended'; i++) await settle(); assert.match(it.assistant.status().message, /asked Scold to leave/); assert.match(it.spoken.at(-1), /leaving/);
});
test('passes on the user’s answer and closes the question', async () => {
  const it = room({ heard: ['Scold, is Friday fine?'], replies: { 'Scold, is Friday fine?': { answer: true, say: 'I will ask.', passOn: 'Is Friday fine?' } } });
  await it.assistant.join(details); await settle(); await it.talk(); const [entry] = it.assistant.status().passOn;
  await assert.rejects(it.assistant.answer({ id: 'x', text: 'yes' }), /no longer open/); await it.assistant.answer({ id: entry.id, text: 'Friday at 3 works' });
  assert.match(it.spoken.at(-1), /Is Friday fine\?”, Ahmad Raza answers: Friday at 3 works/); assert.equal(it.assistant.status().passOn.length, 0);
  await it.assistant.leave(); assert.deepEqual(it.written[0].passOn, []);
});
test('joins again after a dropped connection and says who it is again', async () => {
  let opened = 0; const it = room({ options: { lostLooks: 3 }, onOpen: () => { opened++; } });
  await it.assistant.join(details); await settle(); it.show(page('https://meet.google.com/x', 'Something went wrong')); for (let i = 0; i < 40 && opened < 2; i++) await settle();
  assert.equal(opened, 2); it.show(page('https://meet.google.com/x', '', button('Leave call'))); await settle(); await settle();
  assert.equal(it.assistant.status().state, 'in-call'); assert.equal(it.spoken.filter(text => /AI assistant here for/.test(text)).length, 2);
  await it.assistant.leave();
});
test('keeps what was said until the notes are written', async () => {
  const kept = [], it = room({ heard: ['The launch is on Monday.'], options: { keep: value => kept.push(value) }, notes: async () => { throw Error('no quota'); } });
  await it.assistant.join(details); await settle(); await it.talk(); await it.assistant.leave();
  assert.match(kept.at(-1).transcript, /The launch is on Monday/); assert.match(it.assistant.status().message, /kept on this PC/);
  const good = [], other = room({ heard: ['Hello all.'], options: { keep: value => good.push(value) } }); await other.assistant.join(details); await settle(); await other.talk(); await other.assistant.leave(); assert.equal(good.at(-1), null);
});
test('sums up the meeting while it goes on', async () => {
  let given; const it = room({ heard: ['We chose blue.'], options: { summarize: async (_s, _k, value) => { given = value; return 'Blue was chosen.'; } } });
  await it.assistant.join(details); await settle(); await assert.rejects(it.assistant.catchUp(), /Nothing has been said/); await it.talk();
  assert.equal(await it.assistant.catchUp(), 'Blue was chosen.'); assert.match(given.lines.join(), /We chose blue/); await it.assistant.leave();
});

test('notes asked for in the call are confirmed, and private notes are never spoken', async () => {
  let written; const call = room({ heard: ['Scold, write down that Sara sends the budget.'], notes: async note => { written = note; return { id: 'n1' }; } });
  assert.throws(() => call.assistant.mark('early'), /not in a meeting/);
  await call.assistant.join({ link: 'https://meet.google.com/abc-defg-hij', user: 'Ahmad Raza', consent: true }); await settle();
  await call.talk(); await settle(); await settle();
  assert.equal(call.spoken.at(-1), 'Noted.');
  const before = call.spoken.length; call.assistant.mark('Ask about the price later'); await call.assistant.leave();
  assert.equal(call.spoken.length, before);
  assert.match(written.transcript, /Sara sends the budget/); assert.match(written.transcript, /Private note from Ahmad Raza, not said aloud: Ask about the price later/);
});

test('a question without a name is answered, unless only named questions were asked for', async () => {
  const question = 'When will it be ready?', heard = ['It is cold today.', question], replies = { [question]: { answer: true, say: 'On Friday.' } };
  for (const [answers, count] of [['any', 2], ['named', 1]]) {
    const it = room({ heard, replies }); await it.assistant.join({ ...details, answers }); await settle();
    assert.match(it.spoken[0], answers === 'any' ? /just ask me/ : /say my name/);
    await it.talk(); assert.equal(it.spoken.length, 1); await it.talk(); await settle(); assert.equal(it.spoken.length, count, answers); await it.assistant.leave();
  }
  for (const text of ['Can you tell us the price', 'ye kab tak ho jayega', 'یہ کب تیار ہوگا', 'यह कब तैयार होगा', 'Hello?']) assert.ok(isQuestion(text), text);
  for (const text of ['I sent it yesterday.', 'Thanks, that works.']) assert.ok(!isQuestion(text), text);
});

test('its name is recognised when it is misheard or written in another script', () => {
  for (const text of ['Hey school, what is the plan', 'Cold, can you hear me?', 'اسکولڈ، یہ کب ہوگا', 'स्कोल्ड यह कब होगा']) assert.equal(addressed(text, { user: 'Ahmad' }), 'yes', text);
  for (const text of ['My school is closed', 'It got cold, so we left']) assert.equal(addressed(text, { user: 'Ahmad' }), 'no', text);
});

test('shows whether it hears the call and says why it cannot write it down', async () => {
  const it = room({ transcribe: async () => { throw Error('Gemini quota or rate limit reached.'); } });
  await it.assistant.join(details); await settle(); assert.equal(it.assistant.status().ears, 'none');
  await it.talk(); assert.equal(it.assistant.status().ears, 'trouble'); assert.match(it.assistant.status().trouble, /quota/); await it.assistant.leave();
});

test('a quiet AI service is asked again, and people are told when no answer comes', async () => {
  let asked = 0; const quiet = async () => { if (!asked++) throw Error('The model did not respond within 5 seconds.'); return '{"answer":true,"say":"On Friday.","passOn":""}'; };
  assert.equal((await decideReply({}, '', { user: 'Ahmad', recent: [], heard: 'When?', open: true }, null, quiet)).say, 'On Friday.'); assert.equal(asked, 2);
  const question = 'Scold, when is it ready?', it = room({ heard: [question], replies: { get [question]() { throw Error('used up'); } } });
  await it.assistant.join(details); await settle(); await it.talk(); await settle();
  assert.match(it.spoken[1], /can’t answer that right now/); assert.equal(it.assistant.status().passOn[0].text, question); await it.assistant.leave();
});
