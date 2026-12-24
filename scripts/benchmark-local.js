'use strict';
// Local benchmark with deterministic model responses. No external requests.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
const baseline = process.argv.find(arg => arg.startsWith('--baseline='))?.slice(11) || 'dba70d7';
const delay = Math.max(0, Math.min(1000, Number(process.argv.find(arg => arg.startsWith('--delay='))?.slice(8)) || 0));
const iterations = Math.max(1, Math.min(50, Number(process.argv.find(arg => arg.startsWith('--iterations='))?.slice(13)) || 10));
const cases = [
  { id: 'explain', prompt: 'Explain in two sentences why a rainbow forms.', route: 'chat' },
  { id: 'document', prompt: 'Create an editable document titled Meeting Notes with three short bullet points about preparing an agenda.', route: 'tools', tool: 'create_artifact' },
  { id: 'search', prompt: 'Search the web for the public domain history of the printing press.', route: 'tools', tool: 'browser_search' },
  { id: 'desktop-command', prompt: '/desktop press CTRL+L', route: 'desktop' }
];
let calls = 0, requestBytes = 0;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    calls++; requestBytes += Buffer.byteLength(body);
    const input = JSON.parse(body).messages.at(-1).content;
    const item = cases.find(entry => input.includes(entry.prompt));
    const plan = { route: item?.route || 'chat', reply: 'Fixture response.', steps: [], continue: false };
    if (item?.tool) plan.steps = [{ tool: item.tool, args: item.tool === 'create_artifact'
      ? { kind: 'document', title: 'Meeting Notes', body: '- Prepare agenda\n- Review goals\n- Share agenda' }
      : { query: 'history of the printing press', site: 'web' } }];
    setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(plan) } }] })); }, delay);
  });
});
function load(source, filename, settings) {
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn), on: () => {} };
  const mod = new Module(filename, module);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(root);
  const original = mod.require.bind(mod);
  mod.require = name => name === 'electron' ? { ipcMain } : original(name);
  mod._compile(source, filename);
  mod.exports.registerPlanner({ readSettings: () => settings, modelKey: async () => '' });
  return async item => JSON.parse((await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, {
    taskId: item.id, prompt: item.prompt, history: [], observations: [], workMethod: 'tools', taskMode: 'plan'
  })).output);
}
function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] * 10) / 10;
}
async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const settings = { provider: 'local', model: 'fixture', apiBase: 'http://127.0.0.1:' + server.address().port + '/v1' };
  const previous = execFileSync('git', ['show', baseline + ':planner.js'], { cwd: root, encoding: 'utf8' });
  const planners = {
    baseline: load(previous, path.join(root, 'planner-baseline-local.cjs'), settings),
    current: load(fs.readFileSync(path.join(root, 'planner.js'), 'utf8'), path.join(root, 'planner-current-local.cjs'), settings)
  };
  const { normalizeArtifact, renderArtifact } = require('../artifacts');
  const results = [];
  for (const item of cases) {
    for (const version of ['baseline', 'current']) {
      const times = [], counts = [], bytes = [];
      let correct = 0;
      for (let i = 0; i < iterations; i++) {
        const start = performance.now(), before = calls, beforeBytes = requestBytes;
        const plan = await planners[version](item);
        const valid = plan.route === item.route && (!item.tool || plan.steps?.some(step => step.tool === item.tool));
        if (valid && item.id === 'document') {
          await renderArtifact(normalizeArtifact(plan.steps[0].args), 'docx');
        }
        if (valid) correct++;
        times.push(performance.now() - start); counts.push(calls - before); bytes.push(requestBytes - beforeBytes);
      }
      results.push({ task: item.id, version, iterations, medianMs: percentile(times, .5), p95Ms: percentile(times, .95),
        requestsPerRun: counts.reduce((a, b) => a + b, 0) / iterations, requestBytesPerRun: Math.round(bytes.reduce((a, b) => a + b, 0) / iterations), correct });
    }
  }
  const report = { baseline, transport: process.versions.electron ? 'electron' : 'node', scope: 'Local deterministic model fixture; document DOCX rendered in memory. No desktop actions or live inference.', simulatedDelayMs: delay, results };
  const out = path.join(root, 'work', 'local-planning-benchmark.json');
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
if (process.versions.electron) {
  const { app } = require('electron');
  const profile = path.join(root, 'work', 'benchmark-electron-profile');
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
  app.disableHardwareAcceleration();
  app.whenReady().then(run).then(() => { server.close(); app.exit(0); })
    .catch(error => { fs.writeFileSync(path.join(root, 'work', 'benchmark-electron-error.txt'), error.message); app.exit(1); });
} else {
  run().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => server.close());
}
