'use strict';
// Operates only the disposable fixture process launched by this script.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const { performance } = require('node:perf_hooks');
const { windowsCases } = require('../benchmarks/windows-cases');
const { waitForJsonLine } = require('../benchmarks/fixture-results');
const workflow = require('../desktop-workflow');
const { percentile } = require('../quality-metrics');
const root = path.resolve(__dirname,'..'), work = path.join(root,'work');
function sourceRevision() {
  try {
    const revision = execFileSync('git',['rev-parse','--short','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim();
    const changes = execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim();
    return revision + (changes ? '-dirty' : '');
  } catch { return 'unknown'; }
}
const option = (name, fallback) => process.argv.find(x => x.startsWith('--' + name + '='))?.split('=').slice(1).join('=') || fallback;
const count = Math.min(1000, Math.max(1, Number(option('count','240')) || 240));
const label = String(option('machine','local')).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40) || 'local';
const controlMode = option('control','strict');
if (!['strict','foreground'].includes(controlMode)) throw Error('Choose --control=strict or --control=foreground.');
const dispatchMode = option('dispatch','batch');
if (!['batch','per-action'].includes(dispatchMode)) throw Error('Choose --dispatch=batch or --dispatch=per-action.');
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
const native = path.resolve(root,option('helper','native\\FluffyDesktop.exe'));
let helperCalls = 0;
function helper(job) {
  return new Promise((resolve,reject) => {
    helperCalls++;
    const child = spawn(native,[],{windowsHide:true,stdio:['pipe','pipe','pipe']});
    let out = '', err = '', first = null;
    const timer = setTimeout(() => { child.kill(); reject(Error('Native action timed out.')); },15000);
    child.stdout.on('data',b => { out += b; if (first === null && out.includes('first')) first = performance.now(); }); child.stderr.on('data',b => { err += b; });
    child.stdin.on('error',()=>{}); child.on('error',e => { clearTimeout(timer); reject(e); });
    child.on('close',code => { clearTimeout(timer); code === 0 && ['first\nok','ok'].includes(out.trim().replace(/\r/g,'')) ? resolve(first) : reject(Error(err.trim() || 'Native action failed.')); });
    child.stdin.end(JSON.stringify(job) + '\n');
  });
}
async function elements(handle) {
  const { stdout } = await exec(native,['--elements-window',handle,'10000','10000'],{windowsHide:true,timeout:10000,maxBuffer:200000});
  return stdout.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}
function action(name, role, items, text) {
  return workflow.actionFor({name,role,type:text === undefined ? 'click' : 'type',parameter:'value'}, items, {value:text}, controlMode === 'strict');
}
async function waitFile(file, child) {
  for (let i=0;i<150;i++) {
    if (fs.existsSync(file)) return;
    if (child.exitCode !== null) throw Error('Fixture exited before becoming ready.');
    await delay(100);
  }
  throw Error('Fixture did not start.');
}
async function main() {
  if (process.platform !== 'win32') throw Error('This benchmark requires an interactive Windows desktop.');
  if (!fs.existsSync(native)) throw Error('Build the desktop helper first or pass --helper=PATH.');
  fs.mkdirSync(work,{recursive:true});
  const dir = fs.mkdtempSync(path.join(work,'windows-bench-'));
  const compiler = ['Framework64','Framework'].map(x => path.join(process.env.WINDIR || 'C:\\Windows','Microsoft.NET',x,'v4.0.30319','csc.exe')).find(fs.existsSync);
  if (!compiler) throw Error('The Windows .NET Framework compiler is required.');
  const exe = path.join(dir,'Fixture.exe');
  const fixtureKind = option('fixture','winforms');
  if (!['wpf','winforms'].includes(fixtureKind)) throw Error('Choose wpf or winforms.');
  const framework = path.dirname(compiler), wpf = path.join(framework,'WPF');
  const refs = fixtureKind === 'wpf'
    ? [path.join(wpf,'PresentationCore.dll'),path.join(wpf,'PresentationFramework.dll'),path.join(wpf,'WindowsBase.dll'),
      path.join(wpf,'UIAutomationTypes.dll'),path.join(wpf,'UIAutomationClient.dll'),'System.Xaml.dll']
    : ['System.Windows.Forms.dll','System.Drawing.dll'];
  execFileSync(compiler,['/nologo','/target:winexe',...refs.map(r=>'/reference:' + r),
    '/reference:System.Web.Extensions.dll','/out:' + exe,path.join(root,'benchmarks',fixtureKind === 'wpf' ? 'windows-fixture-wpf.cs' : 'windows-fixture.cs')],{windowsHide:true});
  const fixture = spawn(exe,[dir],{windowsHide:false,stdio:'ignore'});
  const rows = [], started = new Date().toISOString();
  let baselineActivations = 0;
  try {
    await waitFile(path.join(dir,'ready.txt'),fixture);
    const handle = fs.readFileSync(path.join(dir,'ready.txt'),'utf8').trim(), resultFile = path.join(dir,'results.jsonl');
    baselineActivations = Number(fs.readFileSync(path.join(dir,'baseline.txt'),'utf8').trim()) || 0;
    const job = actions => ({windowHandle:handle,width:10000,height:10000,backgroundControl:true,
      strictBackground:controlMode === 'strict',reportProgress:true,actions});
    const offset = Math.max(0, Number(option('offset','0')) || 0);
    for (const item of windowsCases(count + offset).slice(offset)) {
      const start = performance.now(); let firstActionMs = null, controlDiscoveryMs = null, actionDispatchMs = null;
      let verificationMs = null, retries = 0, passed = false, error = null, activationCount = null;
      const helperCallsBefore = helperCalls;
      let failureType = null, externalFocusChange = false, targetActivation = false;
      try {
        let controls = await elements(handle);
        if (rows.length % 10 === 0) {
          // A stale identity must be rejected before retrying against a fresh observation.
          const stale = { ...action('Review record','Button',controls), expectedName:'Old control label' };
          let rejected = false;
          try { await helper(job([stale])); } catch { rejected = true; }
          if (!rejected) throw Error('A stale control was unexpectedly accepted.');
          retries++; controls = await elements(handle);
        }
        const actions = [
          action('Reference field','Edit',controls,item.reference),
          action('Description field','Edit',controls,item.description)
        ];
        if (item.attachment) actions.push(action('Include attachment','CheckBox',controls));
        actions.push(action(item.reviewed ? 'Review record' : 'Commit record','Button',controls));
        controlDiscoveryMs = Math.round(performance.now() - start);
        const dispatchStarted = performance.now();
        let first = null;
        if (dispatchMode === 'per-action') {
          for (const plannedAction of actions) {
            const marker = await helper(job([plannedAction]));
            if (first === null) first = marker;
          }
        } else first = await helper(job(actions));
        firstActionMs = first == null ? null : Math.round(first-start);
        actionDispatchMs = first == null ? null : Math.round(first-dispatchStarted);
        if (item.reviewed) {
          controls = await elements(handle);
          await helper(job([action('Confirm record','Button',controls)]));
        }
        const verificationStarted = performance.now();
        const result = await waitForJsonLine(() => fs.existsSync(resultFile) ? fs.readFileSync(resultFile,'utf8') : '',
          rows.length + 1, { hasExited: () => fixture.exitCode !== null });
        verificationMs = Math.round(performance.now() - verificationStarted);
        if (result.lineCount !== rows.length + 1) throw Error('Unexpected number of committed records.');
        const observed = result.value;
        activationCount = observed.activations;
        passed = observed.reference === item.reference && observed.description === item.description &&
          observed.attachment === item.attachment && observed.reviewed === item.reviewed;
        if (!passed) error = 'Independent fixture state differed from the expected result.';
      } catch (e) {
        error = String(e.message).slice(0,240);
        const focus = error.match(/Foreground changed during strict background input \(before 0x([0-9A-F]+), after 0x([0-9A-F]+), target 0x([0-9A-F]+)\)/i);
        if (focus) {
          targetActivation = focus[2].toLowerCase() === focus[3].toLowerCase();
          externalFocusChange = !targetActivation;
          failureType = targetActivation ? 'target-activated' : 'external-focus-change';
        } else if (error) failureType = 'action-or-verification-failed';
      }
      let fixtureState = null;
      try { fixtureState = JSON.parse(fs.readFileSync(path.join(dir,'state.json'),'utf8')); } catch {}
      rows.push({id:item.id,passed,firstActionMs,controlDiscoveryMs,actionDispatchMs,verificationMs,
        elapsedMs:Math.round(performance.now()-start),helperCalls:helperCalls-helperCallsBefore,retries,activationCount,
        actionActivations:activationCount == null ? null : Math.max(0,activationCount-baselineActivations),
        failureType,externalFocusChange,targetActivation,fixtureState,error});
      if (rows.length % 20 === 0) console.log('Windows fixture cases:',rows.length,'/',count);
      // A failed action may have partially changed the fixture. Stop to avoid contaminating later cases.
      if (!passed) break;
    }
  } finally { fixture.kill(); }
  const times = rows.map(r => r.elapsedMs), first = rows.map(r => r.firstActionMs).filter(Number.isFinite);
  const report = {scope:'Native UI Automation on a disposable Windows fixture; no model inference or third-party app benchmark',
    started,revision:sourceRevision(),fixture:fixtureKind,controlMode,dispatchMode,machine:label,os:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,requested:count,executed:rows.length,
    passed:rows.filter(r=>r.passed).length,medianMs:percentile(times,.5),p95Ms:percentile(times,.95),
    firstActionMedianMs:percentile(first,.5),firstActionP95Ms:percentile(first,.95),
    controlDiscoveryMedianMs:percentile(rows.map(r=>r.controlDiscoveryMs),.5),
    controlDiscoveryP95Ms:percentile(rows.map(r=>r.controlDiscoveryMs),.95),
    actionDispatchMedianMs:percentile(rows.map(r=>r.actionDispatchMs),.5),
    actionDispatchP95Ms:percentile(rows.map(r=>r.actionDispatchMs),.95),
    verificationMedianMs:percentile(rows.map(r=>r.verificationMs),.5),
    verificationP95Ms:percentile(rows.map(r=>r.verificationMs),.95),
    meanHelperCalls:rows.length ? Math.round(rows.reduce((n,r)=>n+r.helperCalls,0)/rows.length*100)/100 : 0,
    retries:rows.reduce((n,r)=>n+r.retries,0),maxFixtureActivations:Math.max(0,...rows.map(r=>r.activationCount || 0)),
    baselineActivations,
    totalActionActivations:rows.reduce((n,r)=>n+(r.actionActivations || 0),0),
    maxActionActivations:Math.max(0,...rows.map(r=>r.actionActivations || 0)),
    externalFocusPauses:rows.filter(r=>r.externalFocusChange).length,
    targetActivationFailures:rows.filter(r=>r.targetActivation).length,rows};
  const file = path.join(work,'windows-benchmark-' + label + '-' + Date.now() + '.json');
  fs.writeFileSync(file,JSON.stringify(report,null,2)); console.log(JSON.stringify({...report,rows:undefined,file},null,2));
  if (report.passed !== count) process.exitCode = 1;
}
main().catch(e => { console.error(e.message); process.exitCode=1; });
