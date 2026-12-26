'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { cases, runInteractionCase, summarizeInteractions } = require('../benchmarks/interaction-simulator');
const args = process.argv.slice(2);
const number = (name, fallback, min, max) => {
  const value = Number(args.find(a => a.startsWith('--' + name + '='))?.split('=')[1] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw Error('Invalid --' + name + '.');
  return value;
};
async function main() {
  const runs = number('runs', 30, 1, 100), modelDelayMs = number('model-ms', 0, 0, 2000);
  const rows = [];
  for (const item of cases) for (let i = 0; i < runs; i++) rows.push(await runInteractionCase(item, modelDelayMs));
  let revision = null, dirty = null;
  try {
    const options = { encoding: 'utf8', stdio: ['ignore','pipe','ignore'] };
    revision = execFileSync('git', ['rev-parse', 'HEAD'], options).trim();
    dirty = Boolean(execFileSync('git', ['status', '--porcelain'], options).trim());
  } catch {}
  const report = { schemaVersion: 1, scope: 'Production decision and review modules with simulated model and app; no desktop input',
    revision, dirty, os: os.platform() + ' ' + os.release(), cpu: os.cpus()[0]?.model, node: process.version,
    modelDelayMs, runsPerCase: runs, summary: summarizeInteractions(rows),
    cases: cases.map(item => ({ id: item.id, ...summarizeInteractions(rows.filter(row => row.id === item.id)) })), rows };
  const dir = path.resolve(__dirname, '..', 'work'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'interaction-benchmark-' + Date.now() + '.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, rows: undefined, file }, null, 2));
  if (report.summary.passed !== rows.length) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
