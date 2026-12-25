'use strict';
// Isolated first launch and restart. No provider calls or existing profile data.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-profile-smoke-'));
try {
  const results = [];
  for (const phase of ['first', 'restart']) {
    const output = execFileSync(require('electron'), [path.join(__dirname, 'fresh-profile-worker.js'),
      '--profile=' + profile, '--phase=' + phase], { encoding: 'utf8', timeout: 45000, windowsHide: true });
    const line = output.split(/\r?\n/).find(value => value.startsWith('SCOLD_PROFILE_RESULT '));
    if (!line) throw Error('The profile worker did not report a result.');
    results.push(JSON.parse(line.slice('SCOLD_PROFILE_RESULT '.length)));
  }
  console.log(JSON.stringify({ scope: 'Fresh isolated Electron profile and restart, source build', results }, null, 2));
} finally {
  const parent = path.resolve(os.tmpdir()), target = path.resolve(profile);
  if (path.dirname(target) === parent && path.basename(target).startsWith('scold-profile-smoke-'))
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
