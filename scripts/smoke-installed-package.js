'use strict';
// Installs the packaged NSIS build into a unique temporary folder and checks
// clean first launch, local onboarding/key persistence, and restart persistence.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const work = path.join(root, 'work');
const installerArg = process.argv.find(arg => arg.startsWith('--installer='))?.slice('--installer='.length);
const installer = path.resolve(root, installerArg || 'dist/Scold-Setup.exe');
const timeoutMs = 180000;

function run(file, args, timeout = timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', expired = false;
    const timer = setTimeout(() => { expired = true; child.kill(); }, timeout);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout = (stdout + chunk).slice(-12000); });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      if (expired) return reject(new Error(path.basename(file) + ' exceeded its time limit.'));
      if (code !== 0) return reject(new Error(path.basename(file) + ' exited with code ' + code + '. ' + (stderr || stdout).slice(-1500)));
      resolve({ stdout, stderr });
    });
  });
}

async function waitForRemoval(file, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (fs.existsSync(file) && Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 250));
  return !fs.existsSync(file);
}

async function main() {
  if (process.platform !== 'win32') throw new Error('The installed package smoke test requires Windows.');
  if (!fs.existsSync(installer) || !fs.statSync(installer).isFile()) throw new Error('Windows installer not found: ' + installer);
  fs.mkdirSync(work, { recursive: true });
  const scratch = fs.mkdtempSync(path.join(work, 'scold-installed-smoke-'));
  const target = path.resolve(scratch);
  try {
    const installDir = path.join(target, 'app');
    const profile = path.join(target, 'scold-installed-smoke-profile');
    await run(installer, ['/S', '/D=' + installDir]);
    const executable = path.join(installDir, 'Fluffy Scold.exe');
    if (!fs.existsSync(executable)) throw new Error('The installer did not create the Fluffy Scold app.');

    const phases = [];
    for (const phase of ['first', 'restart']) {
      await run(executable, [
        '--scold-smoke-profile=' + profile,
        '--scold-smoke-phase=' + phase
      ], 60000);
      const resultFile = path.join(profile, 'packaged-smoke-result-' + phase + '.json');
      if (!fs.existsSync(resultFile)) throw new Error('The installed app did not report its ' + phase + ' launch result.');
      const row = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
      if (row.phase !== phase || row.passed !== true || row.provider !== 'groq' ||
          row.keyPersisted !== true || row.conversationPersisted !== true)
        throw new Error('The installed app failed its ' + phase + ' launch checks.');
      phases.push(row);
    }
    const uninstaller = fs.readdirSync(installDir).find(name => /^uninstall .*\.exe$/i.test(name));
    if (!uninstaller) throw new Error('The installed package did not include its uninstaller.');
    await run(path.join(installDir, uninstaller), ['/S']);
    if (!await waitForRemoval(executable)) throw new Error('The uninstaller left the packaged app executable behind.');
    let cleanup = 'removed';
    try {
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
    } catch (error) {
      // Windows can briefly retain an empty install directory after NSIS exits.
      // Installation, launch, persistence and uninstall have already been checked.
      cleanup = 'temporary directory could not be removed: ' + String(error.code || error.message || error);
    }
    console.log(JSON.stringify({ scope: 'Silent NSIS install, clean first launch, offline key save, restart, and uninstall',
      passed: true, phases, cleanup }, null, 2));
  } catch (error) {
    console.error('Installed package smoke failed. Temporary files are at ' + target);
    throw error;
  }
}

main().catch(error => { console.error(String(error.message || error).slice(0, 2000)); process.exitCode = 1; });
