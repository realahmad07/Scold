'use strict';
// Opt-in validation of the saved Groq credential. Never prints the key or response body.
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { requestModel } = require('../model-client');
if (!process.argv.includes('--live')) { console.error('Pass --live to validate the saved Groq key.'); process.exit(1); }
app.setName('fluffy-scold');
app.setPath('userData', path.join(app.getPath('appData'), 'fluffy-scold'));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const file = path.join(app.getPath('userData'), 'provider-groq.bin');
  if (!fs.existsSync(file)) throw new Error('No saved Groq key.');
  const key = (await safeStorage.decryptStringAsync(fs.readFileSync(file))).result;
  const start = performance.now();
  try {
    const result = await requestModel({ provider: 'groq' }, key, 'Return JSON only: {"ok":true}.',
      [{ role: 'user', content: 'Confirm the connection.' }], null, null, { responseFormat: 'json', deadlineMs: 20000 });
    const valid = JSON.parse(result).ok === true;
    console.log(JSON.stringify({ valid, elapsedMs: Math.round(performance.now() - start) }));
    app.exit(valid ? 0 : 1);
  } catch (error) {
    const message = String(error.message || '');
    console.log(JSON.stringify({ valid: false, elapsedMs: Math.round(performance.now() - start),
      status: Number(message.match(/HTTP (\d+)/)?.[1]) || null,
      category: /timed? ?out|did not respond/i.test(message) ? 'timeout' : /429/.test(message) ? 'rate-limit' : /503/.test(message) ? 'capacity' : /401|403/.test(message) ? 'authentication' : 'request-failed' }));
    app.exit(1);
  }
}).catch(() => { console.error('Could not read the saved Groq credential.'); app.exit(1); });
