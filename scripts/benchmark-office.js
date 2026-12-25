'use strict';
// Opt-in Windows Office benchmark. Only synthetic documents are created.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { summarizeOffice } = require('../benchmarks/office-summary');
const exec = promisify(execFile);
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const option = (key, fallback) => args.find(a => a.startsWith('--' + key + '='))?.slice(key.length + 3) ?? fallback;

async function run() {
  if (!args.includes('--live')) {
    console.log('Windows Office benchmark. Pass --live --runs=1..100 --offset=0..9999 --machine=label. Close Office first.');
    return;
  }
  if (process.platform !== 'win32') throw Error('This benchmark requires Windows and Microsoft Office.');
  const runs = Number(option('runs','1')), offset = Number(option('offset','0'));
  if (!Number.isInteger(runs) || runs < 1 || runs > 100 || !Number.isInteger(offset) || offset < 0 || offset + runs > 10000)
    throw Error('Use 1–100 runs and a case range within 0–9999.');
  const machine = String(option('machine','local')).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40) || 'local';
  const dir = path.join(root,'work'); fs.mkdirSync(dir,{recursive:true});
  const file = path.join(dir, 'office-benchmark-' + machine + '-' + Date.now() + '.json');
  let revision = 'unknown';
  try {
    revision = (await exec('git',['rev-parse','--short','HEAD'],{cwd:root,windowsHide:true})).stdout.trim();
    if ((await exec('git',['status','--porcelain'],{cwd:root,windowsHide:true})).stdout.trim()) revision += '-dirty';
  } catch {}
  const report = { schemaVersion:1, scope:'Real Office helper operations on synthetic files, independently verified from saved OOXML. No model planning.',
    machine, revision, os:os.release(), arch:os.arch(), cpu:os.cpus()[0]?.model, runsRequested:runs, offset, rows:[], summary:[] };
  let shell = 'pwsh.exe';
  try { await exec(shell,['-NoProfile','-Command','$PSVersionTable.PSVersion.Major'],{windowsHide:true,timeout:10000}); }
  catch (error) { if (error.code !== 'ENOENT') throw error; shell = 'powershell.exe'; }
  report.shell = shell;
  function checkpoint() {
    report.summary = summarizeOffice(report.rows);
    fs.writeFileSync(file, JSON.stringify(report,null,2));
  }
  for (let i = 0; i < runs; i++) {
    let output, failed = false, timedOut = false;
    try {
      output = (await exec(shell,['-NoProfile','-STA','-File',path.join(__dirname,'smoke-office.ps1'),
        '-Live','-RemoveFixtures','-CaseIndex',String(offset+i)],{cwd:root,windowsHide:false,timeout:300000,maxBuffer:1000000})).stdout;
    } catch (error) { output = error.stdout; failed = true; timedOut = error.killed === true; }
    let rows;
    try { rows = JSON.parse(String(output || '').replace(/^\uFEFF/, '').trim()); } catch {}
    if (!Array.isArray(rows) || rows.length !== 3 || new Set(rows.map(r => r.kind)).size !== 3 ||
        rows.some(r => !['word','excel','powerpoint'].includes(r.kind))) {
      report.stopped = timedOut ? 'Office smoke timed out. Check for a remaining Office automation instance before retrying.'
        : 'Office smoke could not start or returned an invalid report. Check that Office is closed and installed.';
      checkpoint(); break;
    }
    for (const row of rows) report.rows.push({ kind:row.kind, caseIndex:offset+i, passed:row.passed === true,
      savedPackageVerified:row.savedPackageVerified === true, fixturesRemoved:row.fixturesRemoved === true,
      setupMs:row.setupMs, firstActionMs:row.firstActionMs, taskMs:row.taskMs, ms:row.ms });
    console.log('Office case set', i+1, '/', runs);
    if (failed || rows.some(r => !r.passed || !r.savedPackageVerified || !r.fixturesRemoved)) {
      report.stopped = 'A task or fixture cleanup failed. Inspect the disposable work folder before retrying.';
      checkpoint(); break;
    }
    checkpoint();
  }
  console.log(JSON.stringify({ file, summary:report.summary, stopped:report.stopped || null },null,2));
  if (report.stopped) process.exitCode = 1;
}
if (require.main === module) run().catch(error => { console.error(error.message); process.exitCode = 1; });
