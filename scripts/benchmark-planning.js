'use strict';
// Run with electron scripts/benchmark-planning.js --live [baseline-ref].
// Sends only the fixed synthetic prompts below. Never prints credentials or model replies.
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
if (!args.includes('--live')) {
  console.error('Pass --live to authorize requests to the configured provider.');
  app.exit(1);
}
app.setName('fluffy-scold');
app.setPath('userData', path.join(app.getPath('appData'), 'fluffy-scold'));
app.disableHardwareAcceleration();
const baseline = args.find(arg => !arg.startsWith('--')) || 'dba70d7';
const cases = [
  { id: 'explain', prompt: 'Explain in two sentences why a rainbow forms.', route: 'chat' },
  { id: 'document', prompt: 'Create an editable document titled Meeting Notes with three short bullet points about preparing an agenda.', route: 'tools', tool: 'create_artifact', render: true },
  { id: 'search', prompt: 'Search the web for the public domain history of the printing press.', route: 'tools', tool: 'browser_search' },
  { id: 'desktop-command', prompt: '/desktop press CTRL+L', route: 'desktop' }
];
function loadPlanner(source, filename, settings, key) {
  const handlers = new Map(), listeners = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => listeners.set(name, fn) };
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(root);
  const original = mod.require.bind(mod);
  mod.require = name => name === 'electron' ? { ipcMain } : original(name);
  mod._compile(source, filename);
  mod.exports.registerPlanner({ readSettings: () => settings, modelKey: async () => key });
  const event = { sender: { id: 1 } };
  return async item => {
    const taskId = 'benchmark-' + item.id;
    const timer = setTimeout(() => listeners.get('fluffy:agent:cancel')?.(event, taskId), 20000);
    try {
      const response = await handlers.get('fluffy:agent:plan')(event, { taskId, prompt: item.prompt, history: [], observations: [], workMethod: 'tools', taskMode: 'plan' });
      return JSON.parse(response.output);
    } finally { clearTimeout(timer); }
  };
}
async function run() {
  const data = app.getPath('userData');
  const settings = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'));
  const key = settings.provider === 'local' ? '' : (await safeStorage.decryptStringAsync(fs.readFileSync(path.join(data, 'provider-' + settings.provider + '.bin')))).result;
  const previous = execFileSync('git', ['show', baseline + ':planner.js'], { cwd: root, encoding: 'utf8' });
  const current = fs.readFileSync(path.join(root, 'planner.js'), 'utf8');
  const planners = {
    baseline: loadPlanner(previous, path.join(root, 'planner-baseline-benchmark.cjs'), settings, key),
    current: loadPlanner(current, path.join(root, 'planner-current-benchmark.cjs'), settings, key)
  };
  const { normalizeArtifact, renderArtifact } = require('../artifacts');
  const results = [];
  const output = path.join(root, 'work', 'planning-benchmark.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const save = () => fs.writeFileSync(output, JSON.stringify({ baseline, scope: 'Synthetic planner requests; document export rendered in memory. Other actions are not executed.', results }, null, 2));
  save();
  outer: for (const [index, item] of (args.includes('--quick') ? cases.slice(0, 1) : cases).entries()) {
    for (const version of (index % 2 ? ['current', 'baseline'] : ['baseline', 'current'])) {
      const start = performance.now();
      try {
        const plan = await planners[version](item);
        const planningMs = Math.round(performance.now() - start);
        const correct = plan.route === item.route && (!item.tool || plan.steps?.some(step => step.tool === item.tool));
        let rendered = false;
        if (item.render && correct) {
          const step = plan.steps.find(step => step.tool === item.tool);
          const bytes = await renderArtifact(normalizeArtifact(step.args), 'docx');
          rendered = bytes.length > 0;
        }
        results.push({ task: item.id, version, planningMs, elapsedMs: Math.round(performance.now() - start), correct, rendered });
      } catch (error) {
        const message = String(error?.message || '');
        const category = /cancel/i.test(message) ? 'timeout' : /key|401|403/i.test(message) ? 'authentication' : /429|capacity|503/i.test(message) ? 'provider-busy' : 'request-failed';
        results.push({ task: item.id, version, elapsedMs: Math.round(performance.now() - start), error: category });
      }
      save();
      if (results.length >= 2 && results.slice(-2).every(result => result.error === 'timeout')) break outer;
    }
  }
  const report = { date: new Date().toISOString(), baseline, scope: 'Synthetic planner requests; document export rendered in memory. Other actions are not executed.', results };
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
app.whenReady().then(run).then(() => app.exit(0)).catch(() => { console.error('Benchmark could not read the configured provider or run.'); app.exit(1); });
