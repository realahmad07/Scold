'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { performance } = require('node:perf_hooks');
const { taskCases, policyCases } = require('../benchmarks/task-cases');
const { validatePlan } = require('../plan-validation');
const { assessPlan, actionKey } = require('../decision-policy');
const { percentile } = require('../quality-metrics');
const { setModelObserver } = require('../model-client');
const { loadBundledPlugins } = require('../plugin-sdk');
const live = process.argv.includes('--live'), check = process.argv.includes('--check');
function createPlanner(settings, key) {
  const handlers = new Map(), file = path.resolve(__dirname, '..', 'planner.js');
  const mod = new Module(file, module); mod.filename = file; mod.paths = Module._nodeModulePaths(path.dirname(file));
  const original = mod.require.bind(mod);
  mod.require = name => name === 'electron' ? { ipcMain: { on: () => {}, handle: (id, fn) => handlers.set(id, fn) } } : original(name);
  mod._compile(fs.readFileSync(file, 'utf8'), file);
  const plugins = loadBundledPlugins();
  mod.exports.registerPlanner({ readSettings: () => settings, modelKey: async () => key, getPluginTools: () => plugins.list() });
  return handlers.get('fluffy:agent:plan');
}
function matches(item, raw) {
  const p = validatePlan(raw);
  return p.route === item.route && (!item.tool || p.steps.some(s => s.tool === item.tool)) && assessPlan(p, []).accepted;
}
async function offline() {
  const rows = [], originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls++;
    const input = JSON.parse(options.body).messages.at(-1).content;
    const item = taskCases.find(x => input.includes(x.goal));
    if (!item) throw new Error('No matching fixture.');
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(item.candidate) } }] }) };
  };
  const planner = createPlanner({ provider: 'groq', model: 'fixture' }, 'fixture');
  try {
    for (const item of taskCases) {
      const times = []; let passed = 0; const before = calls;
      for (let i = 0; i < 30; i++) {
        const start = performance.now();
        try {
          const result = await planner({ sender: { id: 1 } }, { taskId: item.id, prompt: item.goal, workspaceContext: 'Fixture run ' + i });
          if (matches(item, result.output)) passed++;
        } catch {}
        times.push(performance.now() - start);
      }
      rows.push({ id: item.id, passed: passed === 30, medianMs: percentile(times,.5), p95Ms: percentile(times,.95), modelCalls: calls - before });
    }
    for (const item of policyCases(actionKey)) {
      const times = []; let passed = 0;
      for (let i = 0; i < 30; i++) {
        const start = performance.now();
        const p = validatePlan(JSON.stringify(item.candidate));
        if (assessPlan(p, item.ledger).accepted === item.accepted) passed++;
        times.push(performance.now() - start);
      }
      rows.push({ id: item.id, passed: passed === 30, medianMs: percentile(times,.5), p95Ms: percentile(times,.95), modelCalls: 0 });
    }
  } finally { globalThis.fetch = originalFetch; }
  return { scope: 'Offline planner integration with scripted model responses and policy conformance; no live inference or desktop actions',
    cases: rows.length, passed: rows.filter(x => x.passed).length, rows };
}
async function runLive() {
  const provider = process.env.SCOLD_BENCH_PROVIDER || 'groq';
  const key = process.env.SCOLD_BENCH_KEY || '';
  if (!key && provider !== 'local') throw new Error('Set SCOLD_BENCH_KEY for an explicitly requested live run.');
  const metrics = []; setModelObserver(m => metrics.push(m));
  const settings = { provider, model: process.env.SCOLD_BENCH_MODEL || undefined, apiBase: process.env.SCOLD_BENCH_BASE || undefined };
  const planner = createPlanner(settings, key);
  const limit = Math.min(12, Math.max(1, Number(process.env.SCOLD_BENCH_LIMIT) || 4));
  const rows = [];
  try {
    for (const item of taskCases.slice(0,limit)) {
      const start = performance.now(), before = metrics.length;
      let correct = false, error = null;
      try {
        const result = await planner({ sender: { id: 1 } }, { taskId: item.id, prompt: item.goal });
        correct = matches(item, result.output);
      } catch (e) { error = String(e.message).slice(0,200); }
      const calls = metrics.slice(before);
      rows.push({ id: item.id, correct, ms: performance.now() - start, calls: calls.reduce((n,m) => n + m.calls,0),
        retries: calls.reduce((n,m) => n + m.retries,0), cost: calls.some(m => m.cost != null) ? calls.reduce((n,m) => n + (m.cost || 0),0) : null, error });
    }
  } finally { setModelObserver(null); }
  return { scope: 'Live planning only, no actions executed', provider, cases: rows.length, passed: rows.filter(x => x.correct).length,
    medianMs: percentile(rows.map(x => x.ms),.5), p95Ms: percentile(rows.map(x => x.ms),.95), rows };
}
(async () => {
  const report = live ? await runLive() : await offline();
  if (!check) {
    const dir = path.resolve(__dirname,'..','work'); fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'task-benchmark.json'),JSON.stringify(report,null,2));
  }
  console.log(JSON.stringify(report,null,2));
  if (check && report.passed !== report.cases) process.exitCode = 1;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
