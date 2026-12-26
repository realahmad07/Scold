'use strict';
// Starts the Windows recognizer only long enough to check initialization.
// Transcripts are discarded and never stored or sent to a provider.
const { spawn } = require('node:child_process');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
if (process.platform !== 'win32' || !process.argv.includes('--live')) {
  console.error('Run on Windows with --live to check microphone initialization.');
  process.exit(1);
}
const start = performance.now();
const child = spawn(path.join(__dirname, '..', 'native', 'FluffyVoice.exe'), ['en-US'], { windowsHide: true });
let buffer = '', result = null;
const timeout = setTimeout(() => finish({ ready: false, reason: 'initialization timed out' }), 12000);
function finish(value) {
  if (result) return;
  result = value;
  clearTimeout(timeout);
  child.kill();
}
child.stdout.setEncoding('utf8');
child.stdout.on('data', chunk => {
  if (result) return;
  buffer += chunk;
  const lines = buffer.split(/\r?\n/); buffer = lines.pop() || '';
  for (const line of lines) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'ready') finish({ ready: true, language: event.text });
      else if (event.type === 'error' || event.type === 'fatal') finish({ ready: false, reason: event.message || 'Windows speech initialization failed' });
    } catch {}
  }
});
child.stderr.resume();
child.on('error', () => finish({ ready: false, reason: 'Windows speech helper could not start' }));
child.on('close', () => {
  clearTimeout(timeout);
  console.log(JSON.stringify({ ...(result || { ready: false, reason: 'recognizer stopped' }), elapsedMs: Math.round(performance.now() - start) }));
  if (!result?.ready) process.exitCode = 1;
});
