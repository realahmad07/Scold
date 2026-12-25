'use strict';
const fs = require('node:fs');
const { summarizeComparison } = require('../benchmarks/comparison-corpus');
try {
  const reports = process.argv.slice(2).map(file => JSON.parse(fs.readFileSync(file,'utf8')));
  if (!reports.length || reports.some(r => r.schemaVersion !== 1 || r.corpusVersion !== 'office-v1' || !Array.isArray(r.rows)))
    throw Error('Pass version 1 verification reports from the same Office corpus.');
  const attempted = r => new Set(r.rows.filter(row => row.status !== 'not-run').map(row => row.id));
  const shared = reports.map(attempted).reduce((a,b) => new Set([...a].filter(id => b.has(id))));
  if (!shared.size) throw Error('Reports have no shared attempted cases.');
  console.log(JSON.stringify({scope:'Shared attempted Office cases',sharedCases:shared.size,
    reports:reports.map(r => ({product:r.product,version:r.version,machine:r.machine,os:r.os,cpu:r.cpu,arch:r.arch,
      timingSource:r.timingSource,totalCases:r.rows.length,summary:summarizeComparison(r.rows.filter(row => shared.has(row.id)))})),
    limitations:'Timing sources may differ. Outcomes are checked from saved files. Compare matching hardware and starting conditions.'},null,2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
