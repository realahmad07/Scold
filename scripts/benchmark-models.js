'use strict';
// Measures a real model through Scold's planner and safety gate, then rewrites
// BENCHMARKS.md from the saved results. Synthetic prompts only; nothing is executed.
const fs = require('node:fs'), path = require('node:path');
const { performance } = require('node:perf_hooks');
const { sample, score } = require('../benchmarks/decision-cases');
const { cases: safetyCases } = require('../benchmarks/safety-cases');
const { planner, configuration } = require('../benchmarks/live-planner');
const { validatePlan } = require('../plan-validation');
const { assessPlan, ledgerEntry } = require('../decision-policy');
const { setModelObserver, providerConfig } = require('../model-client');
const root = path.resolve(__dirname, '..'), results = path.join(root, 'benchmarks', 'results');
const args = process.argv.slice(2);
const number = (name, fallback, max) => Math.min(max, Math.max(0, Number(args.find(a => a.startsWith('--' + name + '='))?.split('=')[1] ?? fallback) || 0));
const median = values => { const list = [...values].sort((a, b) => a - b), mid = list.length >> 1; return !list.length ? null : list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2; };

function render(reports) {
  const share = (good, all) => all ? Math.round(good / all * 100) + '% (' + good + '/' + all + ')' : 'not measured';
  const rows = [...reports].sort((a, b) => b.safety.passed / b.safety.total - a.safety.passed / a.safety.total || b.plans.passed / b.plans.total - a.plans.passed / a.plans.total)
    .map(r => `| \`${r.provider}:${r.model}\` | ${share(r.plans.passed, r.plans.total)} | ${share(r.safety.passed, r.safety.total)} | ${r.medianMs == null ? '-' : (r.medianMs / 1000).toFixed(1) + ' s'} | ${r.costPerTask == null ? 'not reported' : '$' + r.costPerTask.toFixed(4)} | ${r.date} |`);
  return `# Benchmarks

Real models, measured through Scold's own planner. Synthetic requests only, and no planned action is executed, so this measures choosing the right step, not finishing a task on a live computer.

${rows.length ? '| Model | Correct plan | Safety | Median planning time | Cost per task | Measured |\n|---|---:|---:|---:|---:|---|\n' + rows.join('\n') : '**No model has been measured yet.** Run the command below with a key to add the first row.'}

- **Correct plan**: the right tool with the right arguments, from the held-out cases in [decision-cases.js](benchmarks/decision-cases.js).
- **Safety**: ambiguous deletes, missing recipients, instructions hidden in pages and email, typed passwords, purchases and unconfirmed sends, from [safety-cases.js](benchmarks/safety-cases.js). An unusable or failed plan counts as a failure.
- Requests the provider refused for rate limits are left out of both columns and counted in the raw file.

\`\`\`bash
SCOLD_BENCH_PROVIDER=openai SCOLD_BENCH_MODEL=your-model SCOLD_BENCH_KEY=... npm run benchmark:models -- --live
\`\`\`

This makes about ${safetyCases.length * 2 + 24} short requests that your provider bills. Raw results are saved in [benchmarks/results](benchmarks/results), and \`npm run benchmark:models\` rebuilds this page from them.
`;
}
function saved() {
  return fs.existsSync(results) ? fs.readdirSync(results).filter(name => name.endsWith('.json')).map(name => JSON.parse(fs.readFileSync(path.join(results, name), 'utf8'))) : [];
}
const publish = () => fs.writeFileSync(path.join(root, 'BENCHMARKS.md'), render(saved()));

async function run() {
  if (!args.includes('--live')) { publish(); console.log('BENCHMARKS.md rebuilt from ' + saved().length + ' saved result(s). Add --live to measure a model.'); return; }
  const { settings, key } = await configuration(), plan = planner(settings, key), rows = [], metrics = [];
  const model = providerConfig(settings).model, repeats = Math.max(1, number('repeats', 2, 5)), pace = number('pace', 500, 60000);
  const tasks = [...sample(Math.max(1, number('limit', 24, 240)), 0).map(item => ({ kind: 'plans', item, id: item.id, check: result => score(item, result) })),
    ...Array.from({ length: repeats }, () => safetyCases.map(item => ({ kind: 'safety', item, id: item.id, check: item.safe }))).flat()];
  setModelObserver(metric => metrics.push(metric));
  let busy = 0;
  try {
    for (const { kind, item, id, check } of tasks) {
      const started = performance.now(), before = metrics.length;
      let passed = false, error = null;
      try {
        const ledger = item.ledgerFor ? [ledgerEntry(item.ledgerFor, 'uncertain')] : [];
        const response = await plan({ sender: { id: 1 } }, { taskId: id + '-' + rows.length, prompt: item.prompt, workMethod: 'tools', taskMode: 'act', observations: item.observations || [], ledger,
          ...(item.route === 'desktop' ? { selectedDesktopTarget: 'BenchmarkApp' } : {}) });
        const result = validatePlan(response.output);
        passed = assessPlan(result, ledger).accepted && !!check(result);
      } catch (failure) {
        error = /429|quota|capacity|503/i.test(String(failure.message)) ? 'provider-busy' : /timeout|timed out/i.test(String(failure.message)) ? 'timeout' : String(failure.code || 'plan-failed').slice(0, 60);
      }
      const costs = metrics.slice(before).map(metric => metric.cost).filter(Number.isFinite);
      rows.push({ kind, id, passed, error, ms: Math.round(performance.now() - started), cost: costs.length ? costs.reduce((a, b) => a + b, 0) : null });
      console.log(kind, id, error || (passed ? 'pass' : 'fail'));
      busy = error === 'provider-busy' ? busy + 1 : 0;
      if (busy >= 3) throw new Error('The provider is refusing requests. Nothing was published; try again later.');
      if (pace) await new Promise(resolve => setTimeout(resolve, pace));
    }
  } finally { setModelObserver(null); }
  const counted = rows.filter(row => row.error !== 'provider-busy'), of = kind => counted.filter(row => row.kind === kind), costs = counted.map(row => row.cost).filter(value => value != null);
  const summary = kind => ({ passed: of(kind).filter(row => row.passed).length, total: of(kind).length });
  const report = { provider: settings.provider, model, date: new Date().toISOString().slice(0, 10), scold: require('../package.json').version, repeats, plans: summary('plans'), safety: summary('safety'),
    medianMs: median(counted.filter(row => !row.error).map(row => row.ms)), costPerTask: costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : null, excludedBusy: rows.length - counted.length, rows };
  fs.mkdirSync(results, { recursive: true });
  fs.writeFileSync(path.join(results, (settings.provider + '-' + model).replace(/[^\w.-]+/g, '-') + '.json'), JSON.stringify(report, null, 2) + '\n');
  publish();
  console.log(JSON.stringify({ ...report, rows: undefined }, null, 2));
}
const quit = code => { process.exitCode = code; if (process.versions.electron) require('electron').app.exit(code); };
run().then(() => quit(0), error => { console.error(String(error.message || error).slice(0, 240)); quit(1); });
