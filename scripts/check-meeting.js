'use strict';
// Sends Scold to a pretend meeting in a real browser: a true two-way WebRTC call on this PC.
// Checks joining, the introduction, hearing, answering, and leaving. No AI service is used:
// the "transcription" only tells that a voice arrived. On Windows the real Windows voice speaks.
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createMeetingWindow } = require('../src/meetings/meeting-window'), { createMeetingAssistant, wavFile } = require('../src/meetings/meeting-assistant');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms)), windows = process.platform === 'win32';
const until = async (work, what, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await work()) return; await wait(100); } throw new Error('Timed out waiting for ' + what); };
function buzz(seconds) {
  const samples = new Float32Array(16000 * seconds);
  for (let i = 0; i < samples.length; i++) samples[i] = 0.35 * Math.sign(Math.sin(i * 2 * Math.PI * 150 / 16000)) * (i % 4000 < 3200 ? 1 : 0.1);
  return Buffer.from(wavFile(samples));
}
const speak = text => {
  if (!windows) return buzz(2);
  const sound = Buffer.from(execFileSync(path.join(__dirname, '..', 'native', 'FluffyVoice.exe'), ['--wav', 'en'], { input: text, timeout: 20000, maxBuffer: 64 * 1024 * 1024 }).toString().trim(), 'base64');
  assert.equal(sound.subarray(0, 4).toString(), 'RIFF', 'The Windows voice returned a WAV file'); assert.ok(sound.length > 10000);
  return sound;
};
async function main() {
  const executable = windows ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean).map(root => path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(fs.existsSync) : process.env.SCOLD_TEST_BROWSER || '/opt/pw-browsers/chromium';
  assert.ok(executable && fs.existsSync(executable), 'A browser is required');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-meeting-'));
  const server = http.createServer((_request, response) => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(fs.readFileSync(path.join(__dirname, '..', 'test', 'fixtures', 'meeting.html'))); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const place = 'http://127.0.0.1:' + server.address().port + '/', heard = [];
  const room = createMeetingWindow({ userDataPath: () => profile, executable, allow: () => true, extraArgs: windows ? [] : ['--headless=new', '--no-sandbox', '--no-proxy-server'] });
  const assistant = createMeetingAssistant({
    openPage: options => room.open({ ...options, url: place }), speech: async text => speak(text),
    transcribe: async audio => { heard.push(audio.byteLength ?? audio.length); return { text: heard.length === 1 ? 'Scold, when is the report due?' : 'And where will it be held?' }; },
    model: async () => ({ settings: {}, key: '' }), makeNotes: async () => ({ id: 'check' }),
    reply: async (_settings, _key, { heard: text }) => ({ answer: true, say: 'The report is due on Thursday.', passOn: '', text }) });
  const page = code => room.controller().evaluate(code), passed = text => console.log('ok - ' + text);
  try {
    await assistant.join({ link: 'https://meet.google.com/abc-defg-hij', user: 'Test Person', brief: '', consent: true });
    await until(() => assistant.status().state === 'in-call' || assistant.status().state === 'failed', 'the call'); assert.equal(assistant.status().state, 'in-call', assistant.status().message);
    assert.match(await page('window.joinedAs'), /^Scold, AI assistant for Test Person/); assert.deepEqual(await page('window.devices'), ['Scold voice', 'Scold picture']);
    passed('joins under its own name without using the real microphone or camera');
    await until(async () => await page('window.loudMs') > 500, 'the introduction to be heard'); await until(() => !assistant.status().speaking, 'the introduction to end');
    passed('the other side hears the introduction');
    const before = await page('window.loudMs');
    await page('sayAsOther(' + JSON.stringify(speak('Scold, when is the report due?').toString('base64')) + ')');
    await until(() => heard.length, 'the question to arrive'); assert.ok(heard[0] > 16000, 'about a second of sound arrived');
    await until(() => assistant.status().lines.some(line => line.who === 'scold' && /Thursday/.test(line.text)), 'an answer'); await until(async () => await page('window.loudMs') > before + 500, 'the answer to be heard');
    passed('hears a question and answers into the call');
    await until(() => !assistant.status().speaking, 'the answer to end'); await wait(3500);
    const count = heard.length, answers = () => assistant.status().lines.filter(line => line.who === 'scold').length, already = answers();
    await page('sayOnPage(' + JSON.stringify(speak('And where will it be held?').toString('base64')) + ')');
    await until(() => heard.length > count, 'sound that the page plays itself'); await until(() => answers() > already, 'an answer to a question without a name');
    passed('hears sound the page plays while the call track is silent, and answers without being named');
    await until(() => !assistant.status().speaking, 'the last answer to end'); await assistant.leave();
    assert.equal(assistant.status().state, 'ended', assistant.status().message); passed('leaves when told to');
  } finally {
    if (process.exitCode || assistant.status().state !== 'ended') console.log(JSON.stringify(assistant.status()));
    room.stop(); server.close(); await wait(1500);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
  }
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
