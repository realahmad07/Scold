'use strict';
const fs=require('node:fs');
const {percentile}=require('../quality-metrics');
const files=process.argv.slice(2);
if (!files.length) { console.error('Pass one or more Windows benchmark JSON report paths.'); process.exit(1); }
const reports=files.map(file=>JSON.parse(fs.readFileSync(file,'utf8')));
const fixture=reports[0].fixture;
if (!fixture || reports.some(r=>r.fixture!==fixture || !Array.isArray(r.rows) || !r.machine))
  throw Error('Use reports with the same fixture and a machine label.');
const machines=new Map();
for (const r of reports) {
  const group=machines.get(r.machine) || {machine:r.machine,os:r.os,cpu:r.cpu,runs:0,rows:[]};
  group.runs++; group.rows.push(...r.rows); machines.set(r.machine,group);
}
const shared=[...machines.values()].map(m=>new Set(m.rows.map(r=>r.id))).reduce((a,b)=>new Set([...a].filter(x=>b.has(x))));
const summary=[...machines.values()].map(m=>{
  const rows=m.rows.filter(r=>shared.has(r.id)), elapsed=rows.map(r=>r.elapsedMs), first=rows.map(r=>r.firstActionMs);
  return {machine:m.machine,os:m.os,cpu:m.cpu,runs:m.runs,samples:rows.length,passed:rows.filter(r=>r.passed).length,
    medianMs:percentile(elapsed,.5),p95Ms:percentile(elapsed,.95),firstActionMedianMs:percentile(first,.5),
    firstActionP95Ms:percentile(first,.95),retries:rows.reduce((n,r)=>n+(r.retries||0),0)};
});
console.log(JSON.stringify({scope:'Same Windows fixture and shared case IDs only',fixture,sharedCases:shared.size,
  distinctMachineLabels:machines.size,summary,limitations:'Machine labels are supplied by operators. Fixture results do not measure model decisions or competitor performance.'},null,2));
