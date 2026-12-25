'use strict';
const { percentile } = require('../quality-metrics');

function summarizeOffice(rows) {
  const kinds = ['word','excel','powerpoint'];
  return kinds.map(kind => {
    const items = rows.filter(row => row.kind === kind);
    const passed = items.filter(row => row.passed && row.savedPackageVerified);
    return { kind, attempts:items.length, verified:passed.length,
      firstActionMedianMs:percentile(passed.map(r => r.firstActionMs), .5),
      firstActionP95Ms:percentile(passed.map(r => r.firstActionMs), .95),
      taskMedianMs:percentile(passed.map(r => r.taskMs), .5),
      taskP95Ms:percentile(passed.map(r => r.taskMs), .95),
      totalMedianMs:percentile(passed.map(r => r.ms), .5) };
  });
}

function compareOfficeReports(reports) {
  if (!Array.isArray(reports) || !reports.length || reports.some(r => !r || r.schemaVersion !== 1 ||
      !r.machine || !Array.isArray(r.rows))) throw Error('Use version 1 Office benchmark reports.');
  const groups = new Map();
  for (const report of reports) {
    const key = JSON.stringify([report.machine,report.revision,report.os,report.cpu,report.arch]);
    const group = groups.get(key) || {machine:report.machine,revision:report.revision,os:report.os,cpu:report.cpu,
      arch:report.arch,runs:0,rows:[]};
    group.runs++; group.rows.push(...report.rows); groups.set(key,group);
  }
  const identity = row => row.kind + ':' + row.caseIndex;
  const shared = [...groups.values()].map(g => new Set(g.rows.map(identity)))
    .reduce((a,b) => new Set([...a].filter(id => b.has(id))));
  if (!shared.size) throw Error('Reports have no shared Office cases.');
  return { scope:'Shared synthetic Office cases only', sharedCases:shared.size,
    distinctMachineLabels:new Set(reports.map(r => r.machine)).size,
    groups:[...groups.values()].map(g => ({...g, rows:undefined,
      summary:summarizeOffice(g.rows.filter(row => shared.has(identity(row))))})),
    limitations:'Only verified operations contribute latency. These tests exercise the Office helper, without model planning or competitor software.' };
}
module.exports = { summarizeOffice, compareOfficeReports };
