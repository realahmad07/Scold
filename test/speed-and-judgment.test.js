'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const { tuningFor, outputLimit, HEADROOM } = require('../model-tuning');
const { requestModel, warmConnection } = require('../model-client');
const { fastSettings, fastDecision } = require('../decision-models');
const { requestDesktopDecision, parseDesktopDecision } = require('../desktop-decision');
const guard = require('../decision-guard'), turns = require('../voice-turns');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('each model gets only thinking controls it supports, with room to answer', () => {
  const body = (...args) => tuningFor(...args).body;
  assert.deepEqual(body('anthropic', 'claude-sonnet-5-6', 'none'), { output_config: { effort: 'low' } });
  assert.deepEqual(body('anthropic', 'claude-haiku-5-5', 'none').thinking, { type: 'disabled' });
  for (const old of ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-3-5-haiku-20241022', 'claude-sonnet-4-20250514']) assert.deepEqual(body('anthropic', old, 'low'), {}, old);
  assert.deepEqual(body('gemini', 'gemini-3.8-flash', 'none'), { thinkingConfig: { thinkingLevel: 'low' } });
  assert.deepEqual(body('gemini', 'gemini-2.5-flash', 'none'), { thinkingConfig: { thinkingBudget: 0 } });
  assert.deepEqual(body('openai', 'gpt-4.1-mini', 'low'), {});
  assert.deepEqual(body('openai', 'gpt-6-luna', 'low', false), {}, 'custom servers are left alone');
  assert.equal(outputLimit(tuningFor('gemini', 'gemini-3.8-flash', 'none'), 512), 512 + HEADROOM);
  assert.equal(outputLimit(tuningFor('anthropic', 'claude-sonnet-4-5', 'none'), 512), 512);
});

async function withFetch(reply, run) {
  const original = global.fetch, bodies = [];
  global.fetch = async (_url, options) => { const body = JSON.parse(options.body); bodies.push(body); return reply(body, bodies.length); };
  try { return await run(bodies); } finally { global.fetch = original; }
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

test('a model that refuses the thinking control is asked again without it, then remembered', async () => {
  const settings = { provider: 'anthropic', model: 'claude-opus-7-0' }, ask = () => requestModel(settings, 'k', 'Rules', [{ role: 'user', content: 'Hi' }], null, null, { reasoningEffort: 'low', maxOutputTokens: 100 });
  await withFetch(body => body.output_config ? json({ error: { message: 'output_config.effort is not supported' } }, 400) : json({ content: [{ type: 'text', text: 'ok' }] }), async bodies => {
    assert.equal(await ask(), 'ok'); assert.equal(bodies.length, 2);
    assert.equal(await ask(), 'ok'); assert.equal(bodies.length, 3);
    assert.deepEqual(bodies[0].system[0].cache_control, { type: 'ephemeral' });
  });
  await withFetch(() => json({ error: { message: 'messages: invalid' } }, 400), async bodies => {
    await assert.rejects(requestModel({ provider: 'anthropic', model: 'claude-opus-8-0' }, 'k', 'R', [{ role: 'user', content: 'Hi' }], null, null, { reasoningEffort: 'low' }), /invalid/);
    assert.equal(bodies.length, 1, 'other errors are not retried');
  });
});

test('a fast model is chosen automatically only for the same official provider', async () => {
  assert.equal(fastSettings({ provider: 'anthropic', model: 'claude-sonnet-5-6' }).model, 'claude-haiku-5-5');
  assert.equal(fastSettings({ provider: 'anthropic', model: 'claude-haiku-5-5' }), null);
  assert.equal(fastSettings({ provider: 'openai', model: 'x', apiBase: 'https://my-gateway.example/v1' }), null);
  assert.equal(fastSettings({ provider: 'groq' }), null);
  assert.equal(fastSettings({ provider: 'openai', model: 'main', roleModels: { openai: { fast: 'main' } } }), null, 'naming the main model turns it off');
  assert.equal(fastSettings({ provider: 'openai', model: 'main', roleModels: { openai: { fast: 'mine' } } }).model, 'mine');
  const settings = { provider: 'gemini', model: 'gemini-pro-x' };
  await withFetch(() => json({ error: { message: 'model not found' } }, 404), async () => assert.equal(await fastDecision(settings, 'k', [], 'Hi'), null));
  assert.equal(fastSettings(settings), null, 'an unavailable automatic model is not tried twice');
});

test('uncertain and recovering desktop steps get a more careful decision', async () => {
  const settings = { provider: 'anthropic', model: 'main', roleModels: { anthropic: { deep: 'deep' } } };
  const plan = (confidence, x = 1) => JSON.stringify({ status: 'continue', confidence, actions: [{ type: 'click', x, y: 1 }] });
  const run = async (replies, recovery) => {
    const calls = [];
    const output = await requestDesktopDecision(async (s, ...rest) => { calls.push([s.model, rest.at(-1).reasoningEffort]); const next = replies[calls.length - 1]; if (next instanceof Error) throw next; return next; }, settings, 'k', 'I', [], 'img', null, recovery);
    return { calls, x: JSON.parse(output).actions[0].x };
  };
  assert.deepEqual(await run([plan('high')]), { calls: [['main', 'none']], x: 1 });
  assert.deepEqual(await run([plan('low'), plan('high', 2)]), { calls: [['main', 'none'], ['deep', 'medium']], x: 2 });
  assert.deepEqual(await run([Error('no image input'), plan('high', 3)], true), { calls: [['deep', 'medium'], ['main', 'medium']], x: 3 });
});

test('longer batches are limited to filling named fields', () => {
  const field = i => ({ type: 'uia_type', elementId: i, expectedName: 'F' + i, text: 'x' }), press = { type: 'uia_click', elementId: 9, expectedName: 'Next' };
  const ok = actions => { try { parseDesktopDecision(JSON.stringify({ status: 'continue', actions })); return true; } catch { return false; } };
  assert.equal(ok([1, 2, 3, 4, 5].map(field).concat(press)), true);
  assert.equal(ok([press, field(1), field(2), field(3)]), false);
  assert.equal(ok([1, 2, 3].map(field).concat({ type: 'click', x: 1, y: 1 })), false);
  assert.equal(ok([1, 2, 3, 4, 5, 6, 7].map(field)), false);
});

test('expected results and repeated loops are judged locally', () => {
  const label = name => [{ name }];
  assert.equal(guard.checkExpectation('Saved.', label('Edit'), label('File saved')), 'met');
  assert.equal(guard.checkExpectation('Saved', label('Edit'), label('Edit')), 'missing');
  assert.equal(guard.checkExpectation('Saved', label('Saved'), label('Saved')), null, 'text that was already there proves nothing');
  const difference = (a, b) => Math.abs(a - b), steps = [{ signature: 1, action: 'a' }, { signature: 5, action: 'b' }, { signature: 1, action: 'a' }];
  assert.equal(guard.isLoop(steps, 1, 'a', difference, .1), true);
  assert.equal(guard.isLoop(steps, 5, 'b', difference, .1), false);
  assert.equal(guard.isLoop(steps, 3, 'a', difference, .1), false);
});

test('the connection opens early without sending a request', () => {
  const opened = [], session = { preconnect: value => opened.push(value) };
  assert.equal(warmConnection({ provider: 'anthropic' }, session, 1e6), true);
  assert.equal(warmConnection({ provider: 'anthropic' }, session, 1e6 + 1000), false);
  assert.equal(warmConnection({ provider: 'local' }, session, 2e6), false);
  assert.deepEqual(opened, [{ url: 'https://api.anthropic.com', numSockets: 1 }]);
});

test('wake phrase, voice choice and turn timing', () => {
  assert.equal(turns.wakeCommand('Hey Scold, open my mail'), 'open my mail');
  assert.equal(turns.wakeCommand('hey scald'), '');
  for (const text of ['hey scolding is bad', 'they scold me', 'open my mail', 'scold him later']) assert.equal(turns.wakeCommand(text), null, text);
  assert.equal(turns.remainingDelay('please open my mail inbox now', 650), 120);
  assert.equal(turns.remainingDelay('send this to', 650), 1250);
  const voice = (name, lang) => ({ name, lang, localService: true }), voices = [voice('David', 'en-US'), voice('Aria Natural', 'en-US'), voice('Kalpana', 'hi-IN')];
  assert.equal(turns.pickVoice(voices, 'Hello', 'en-US').name, 'Aria Natural');
  assert.equal(turns.pickVoice(voices, 'नमस्ते', 'en-US').name, 'Kalpana');
  assert.equal(turns.pickVoice(voices, 'سلام', 'en-US'), null);
});

test('page scripts load together and every control they wire exists', () => {
  const html = read('index.html');
  // The page's scripts share one scope, so a name declared twice stops the second file from loading.
  const stub = new Proxy(function () {}, { get: (_t, key) => key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? [][Symbol.iterator] : stub, apply: () => stub, construct: () => stub, set: () => true });
  const context = vm.createContext({ document: stub, window: stub, navigator: { language: 'en', userAgent: 'Windows' }, localStorage: stub, console, Option: stub, Event: stub, requestAnimationFrame() {}, setTimeout() {}, setInterval() {}, clearTimeout() {}, clearInterval() {} });
  for (const [, file] of html.matchAll(/<script src="([^"]+)"/g)) {
    const source = read(file);
    try { vm.runInContext(source, context, { filename: file }); }
    catch (error) { assert.ok(!/already been declared/.test(error.message), file + ': ' + error.message); }
    for (const [, id] of source.matchAll(/\$\('#([\w-]+)'\)\.(?:on\w+ ?=|addEventListener)/g)) assert.ok(html.includes('id="' + id + '"'), file + ' uses missing #' + id);
    assert.doesNotMatch(source, /(^|[^$])\$\('[^']*'\)\.(?:forEach|map|filter)\(/, file + ' treats one element as a list');
  }
  for (const api of ['ScoldDecisionPolicy', 'ScoldRecovery', 'ScoldDecisionGuard', 'ScoldDirect']) assert.ok(vm.runInContext('typeof ' + api, context) === 'object', api);
});

test('plain window commands run without a model only when one control matches', () => {
  const { parseDirect, resolveDirect } = require('../desktop-direct');
  const control = (id, role, name, height = 20) => ({ id, role, name, x: 10, y: id * 30, width: 80, height, enabled: true });
  const window = [control(0, 'Button', '&Save'), control(1, 'Edit', 'Name:'), control(2, 'Button', 'OK'), control(3, 'Button', 'OK'), control(4, 'Text', 'Help'), control(5, 'Edit', 'Text editor', 400), control(6, 'TabItem', 'View')];
  assert.deepEqual(resolveDirect('Please click the Save button.', window).actions, [{ type: 'uia_click', elementId: 0, expectedName: '&Save', x: 50, y: 10 }]);
  assert.deepEqual(resolveDirect('type Ali Khan into the Name field', window).actions[0], { type: 'uia_type', elementId: 1, expectedName: 'Name:', text: 'Ali Khan', x: 50, y: 40 });
  assert.equal(resolveDirect('select the View tab', window).actions[0].elementId, 6);
  for (const text of ['click OK', 'click Help', 'click Export', 'type hi into Text editor', 'click the first result', 'click the View button'])
    assert.equal(resolveDirect(text, window), null, text);
  for (const text of ['click Save and close the window', 'click Save then OK', 'open Settings', 'type a poem about rain', 'type hi in there', 'click Save if it is enabled']) assert.equal(parseDirect(text), null, text);
  assert.equal(resolveDirect('click Save', window.concat(Array.from({ length: 60 }, (_, i) => control(10 + i, 'Text', 'x')))), null);
});

function conversation({ wake = false, talking = () => false } = {}) {
  const sent = [], plans = [], timers = [], status = {};
  const context = vm.createContext({ console, Date, Math, Promise, ScoldVoiceTurns: turns, ScoldLocalCommands: require('../local-commands'),
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].fn = null; },
    document: { querySelector: id => id === '#voice-wake' ? { checked: wake } : id === '#voice-conversation-status' ? status : null }, $: () => status, $$: () => [], onlineVoiceSessions: new Map([['c', { talking: () => talking() }]]),
    window: { fluffy: { warmModel() {}, cancelAgentTask() {}, stopVoice: async () => {}, planTask: async payload => { plans.push(payload.prompt); return {}; } } },
    uncertainVoice: event => event.confidence < .7, reviewVoiceTranscript: async () => { sent.push('REVIEW'); }, activeAgentRun: null, activeScreenTask: null, isSubmittingTask: false,
    nativeSpeaking: false, stopNativeSpeech() {}, getActiveSpaceContext: () => '', sendTask: (text, prepared) => sent.push([text, !!prepared]), toast() {} });
  vm.runInContext(read('voice-conversation.js') + "\nconversationVoice={id:'c',parts:[],previewId:'',preview:null};", context);
  const flush = async () => { for (const timer of timers.splice(0).sort((a, b) => a.ms - b.ms)) { timer.fn?.(); await 0; await 0; } };
  return { sent, plans, timers, status, flush, run: code => vm.runInContext(code, context), say: (text, extra) => context.receiveConversationVoice({ id: 'c', type: 'final', text, ...extra }) };
}
test('planning starts in the pause after speech and that plan is reused', async () => {
  const voice = conversation();
  voice.say('Summarise the notes from my last meeting');
  assert.deepEqual(voice.timers.map(timer => timer.ms), [60, 600]);
  await voice.flush();
  assert.equal(voice.plans.length, 1);
  assert.deepEqual(voice.sent, [['Summarise the notes from my last meeting', true]]);
});
test('a request waits while the person has started talking again', async () => {
  let talking = true; const voice = conversation({ talking: () => talking });
  voice.say('Summarise the notes from my last meeting', { quietMs: 900 });
  await voice.flush(); assert.equal(voice.sent.length, 0);
  talking = false; await voice.flush(); assert.equal(voice.sent.length, 1);
});
test('with the wake phrase on, background talk starts nothing', async () => {
  const voice = conversation({ wake: true });
  voice.say('Summarise the notes from my last meeting'); voice.say('mumbled words here', { confidence: .2 });
  await voice.flush(); assert.deepEqual([voice.sent, voice.plans], [[], []]);
  voice.say('Hey Scold, summarise the notes from my last meeting');
  await voice.flush(); assert.equal(voice.sent[0][0], 'summarise the notes from my last meeting');
  voice.say('Now email that summary to nobody yet');
  await voice.flush(); assert.equal(voice.sent.length, 2, 'follow-ups need no wake phrase');
});

test('Scold ignores its own voice even when the microphone mishears it', async () => {
  const { soundsLike } = turns;
  for (const heard of ['voice conversation is on', 'voice conversion is own', 'boys conversation is on', 'voice conversations'])
    assert.equal(soundsLike(heard, 'Voice conversation is on.'), true, heard);
  for (const heard of ['open the calculator', 'send it to Ali', 'what is on my calendar', 'yes'])
    assert.equal(soundsLike(heard, 'Voice conversation is on.'), false, heard);
  const voice = conversation();
  voice.run("nativeSpeaking = true; var spoken = { text: 'I found three files in your folder.' }; trackSpokenText(spoken)");
  voice.say('I found tree files in you folder'); voice.say('mumble', { confidence: .2 });
  voice.run('nativeSpeaking = false; spoken.onend()');
  voice.say('found three piles in your folder', { quietMs: 300 });
  await voice.flush();
  assert.deepEqual(voice.sent, []);
  voice.say('Open the second one in Word'); await voice.flush();
  assert.deepEqual(voice.sent.map(item => item[0]), ['Open the second one in Word']);
});

test('starting voice says nothing aloud, and a stop reason stays on screen', () => {
  const voice = conversation();
  voice.run("var spokenAloud = []; speakAgentReply = text => spokenAloud.push(text)");
  voice.run("receiveConversationVoice({ id: 'c', type: 'ready' })");
  assert.equal(voice.run('spokenAloud.length'), 0);
  voice.run("receiveConversationVoice({ id: 'c', type: 'notice', message: 'say it again.' })");
  assert.equal(voice.run('!!conversationVoice'), true);
  voice.run("receiveConversationVoice({ id: 'c', type: 'error', message: 'Microphone disconnected.' })");
  assert.equal(voice.run('conversationVoice'), null);
  assert.match(voice.status.textContent, /Microphone disconnected/);
  assert.equal(voice.status.hidden, false);
});
