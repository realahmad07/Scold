'use strict';
const { percentile } = require('../quality-metrics');

function compareWindowsReports(reports) {
  if (!Array.isArray(reports) || !reports.length || !reports[0]) throw Error('Provide at least one Windows report.');
  const fixture = reports[0].fixture;
  const controlMode = reports[0].controlMode || 'unknown';
  const dispatchMode = reports[0].dispatchMode || 'unknown';
  if (!fixture || reports.some(r => !r || r.fixture !== fixture || !Array.isArray(r.rows) || !r.machine))
    throw Error('Use reports with the same fixture and a machine label.');
  if (reports.some(r => (r.controlMode || 'unknown') !== controlMode || (r.dispatchMode || 'unknown') !== dispatchMode))
    throw Error('Control and dispatch modes must match across reports.');
  const groups = new Map();
  for (const r of reports) {
    const revision = r.revision || 'unknown';
    const key = JSON.stringify([r.machine, revision, r.os, r.cpu, r.arch]);
    const group = groups.get(key) || { machine:r.machine, revision, os:r.os, cpu:r.cpu, arch:r.arch, runs:0, rows:[] };
    group.runs++; group.rows.push(...r.rows); groups.set(key, group);
  }
  const shared = [...groups.values()].map(g => new Set(g.rows.map(r => r.id)))
    .reduce((a,b) => new Set([...a].filter(id => b.has(id))));
  if (!shared.size) throw Error('Reports have no shared case IDs.');
  const summary = [...groups.values()].map(g => {
    const rows = g.rows.filter(r => shared.has(r.id));
    const elapsed = rows.map(r => r.elapsedMs), first = rows.map(r => r.firstActionMs);
    return { machine:g.machine, revision:g.revision, os:g.os, cpu:g.cpu, arch:g.arch, runs:g.runs,
      samples:rows.length, passed:rows.filter(r => r.passed).length,
      medianMs:percentile(elapsed,.5), p95Ms:percentile(elapsed,.95),
      firstActionMedianMs:percentile(first,.5), firstActionP95Ms:percentile(first,.95),
      retries:rows.reduce((n,r) => n + (r.retries || 0),0) };
  });
  return { scope:'Same Windows fixture and shared case IDs only', fixture, controlMode, dispatchMode,
    sharedCases:shared.size, distinctMachineLabels:new Set(reports.map(r => r.machine)).size, summary,
    limitations:'Machine labels and revisions are supplied by the test environment. Times include failed cases. Fixtures exclude model inference and competitor performance.' };
}
module.exports = { compareWindowsReports };
