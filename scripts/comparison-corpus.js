'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeCases, verifyOutput, summarizeComparison } = require('../benchmarks/comparison-corpus');
const root = path.resolve(__dirname,'..');
const args = process.argv.slice(2), command = args[0];
const option = (key, fallback) => args.find(x => x.startsWith('--' + key + '='))?.slice(key.length + 3) ?? fallback;
const directory = path.resolve(option('dir',path.join(root,'work','comparison-corpus')));
const slug = value => { if (!/^[a-zA-Z0-9_-]{1,48}$/.test(value || '')) throw Error('Use a run name containing letters, numbers, underscores or hyphens.'); return value; };
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
const write = (file, value) => fs.writeFileSync(file,JSON.stringify(value,null,2) + '\n');
async function main() {
  if (command === 'create') {
    const cases = makeCases(Number(option('count','10')));
    if (fs.existsSync(directory) && fs.readdirSync(directory).length) throw Error('Choose an empty or new corpus directory.');
    fs.mkdirSync(path.join(directory,'inputs'),{recursive:true});
    const { renderArtifact } = require('../artifacts');
    for (const item of cases) {
      const bytes = await renderArtifact(item.artifact,item.ext);
      fs.writeFileSync(path.join(directory,'inputs',item.id + '.' + item.ext),bytes,{flag:'wx'});
    }
    write(path.join(directory,'manifest.json'),{schemaVersion:1,corpusVersion:'office-v1',cases:cases.map(({artifact,...item}) => item)});
    console.log('Created',cases.length,'synthetic Office tasks in',directory); return;
  }
  if (!['init','verify'].includes(command)) throw Error('Use create, init or verify. See docs/comparison-benchmarks.md.');
  const manifest = read(path.join(directory,'manifest.json'));
  if (manifest.schemaVersion !== 1 || manifest.corpusVersion !== 'office-v1' || !Array.isArray(manifest.cases)) throw Error('Unsupported corpus.');
  const name = slug(option('run','')), runDir = path.join(directory,'runs',name);
  if (command === 'init') {
    fs.mkdirSync(path.dirname(runDir),{recursive:true}); fs.mkdirSync(runDir);
    fs.mkdirSync(path.join(runDir,'outputs'));
    write(path.join(runDir,'run.json'),{schemaVersion:1,product:option('product',name),version:option('version','unknown'),
      machine:option('machine','local'),os:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,
      tasks:manifest.cases.map(c => ({id:c.id,status:'not-run',firstActionMs:null,elapsedMs:null,interventions:0}))});
    console.log('Created run',runDir); return;
  }
  const run = read(path.join(runDir,'run.json'));
  if (run.schemaVersion !== 1 || !Array.isArray(run.tasks)) throw Error('Unsupported run record.');
  const records = new Map(run.tasks.map(t => [t.id,t]));
  const rows = [];
  for (const item of manifest.cases) {
    const task = records.get(item.id) || {}, status = ['completed','failed','paused'].includes(task.status) ? task.status : 'not-run';
    let verified = false, issue = null;
    if (status === 'completed') {
      try {
        const file = path.join(runDir,'outputs',item.id + '.' + item.ext);
        if (fs.statSync(file).size > 20000000) throw Error('File too large.');
        verified = await verifyOutput(item,fs.readFileSync(file));
        if (!verified) issue = 'outcome-mismatch';
      } catch { issue = 'missing-or-unreadable-output'; }
    }
    const duration = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null;
    const firstActionMs = duration(task.firstActionMs), elapsedMs = duration(task.elapsedMs);
    const timingValid = firstActionMs !== null && elapsedMs !== null && firstActionMs <= elapsedMs;
    rows.push({id:item.id,kind:item.kind,status,verified,issue,firstActionMs:timingValid ? firstActionMs : null,
      elapsedMs:timingValid ? elapsedMs : null,interventions:Math.max(0,Number(task.interventions) || 0)});
  }
  const report = {schemaVersion:1,corpusVersion:manifest.corpusVersion,product:run.product,version:run.version,
    machine:run.machine,os:run.os,arch:run.arch,cpu:run.cpu,summary:summarizeComparison(rows),rows,
    timingSource:run.timingSource || 'Operator recorded; saved outcomes independently checked.'};
  write(path.join(runDir,'verification.json'),report);
  console.log(JSON.stringify(report.summary,null,2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
