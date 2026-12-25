'use strict';
// Measures the real renderer task runner with local, deterministic model and tool fixtures.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'agent-tools.js'), 'utf8');
const previous = source.replace('plan.continue === false && terminalOutcome)', 'plan.continue === false && false && terminalOutcome)');
if (previous === source) throw Error('Could not locate the terminal evidence shortcut.');
const runs = Math.max(1, Math.min(50, Number(process.argv.find(x => x.startsWith('--runs='))?.slice(7)) || 10));
const delay = Math.max(0, Math.min(1000, Number(process.argv.find(x => x.startsWith('--delay='))?.slice(8)) || 100));
const chat = { route: 'chat', reply: 'Complete', steps: [], continue: false };
const cases = [
  { name: 'document', steps: [{ tool: 'create_artifact', args: { kind: 'document', title: 'Notes', body: 'Example' } }] },
  { name: 'playback', steps: [{ tool: 'browser_youtube_play', args: { query: 'Example track' } }] },
  { name: 'multi-step', steps: [{ tool: 'open_app', args: { name: 'Notepad' } },
    { tool: 'create_artifact', args: { kind: 'document', title: 'Notes', body: 'Example' } }] }
];
function element() {
  return { children: [], dataset: {}, textContent: '', classList: { add() {}, remove() {} },
    append(...nodes) { this.children.push(...nodes); }, replaceChildren(...nodes) { this.children = nodes; }, remove() {} };
}
async function execute(code, item, interrupt = false) {
  let calls = 0, pending, timer, actions = 0;
  const context = vm.createContext({
    document: { createElement: element, createTextNode: text => ({ textContent: text }) },
    window: { crypto: { randomUUID: () => 'fixture' }, fluffy: {
      planTask: () => new Promise((resolve, reject) => {
        const plan = calls++ === 0 ? { route: 'tools', reply: 'Working', steps: item.steps, continue: false } : chat;
        pending = reject;
        timer = setTimeout(() => resolve({ output: JSON.stringify(plan), provider: 'fixture' }), delay);
      }),
      cancelAgentTask: () => { clearTimeout(timer); pending?.(Error('Request cancelled.')); },
      browserAction: async () => { actions++; return { found: true, title: 'Example', playback: { verified: true } }; },
      openApp: async name => { actions++; return { opened: name }; }
    } },
    $: () => ({ value: 'tools' }), activeSpaceId: 'personal', isLocalOfficeCommand: () => false,
    getActiveSpaceContext: () => '', createArtifactCard: () => { actions++; },
    setAgentMood() {}, persistAgentThread() {}, speakAgentReply() {}
  });
  vm.runInContext(code, context);
  context.saveAgentTaskCheckpoint = () => ({});
  context.clearAgentTaskCheckpoint = () => {};
  context.addResumeTaskControl = () => {};
  context.answer = element();
  const start = performance.now();
  const running = vm.runInContext("runAgentTask('Fixture', [], answer, 'act')", context);
  if (interrupt) vm.runInContext('stopAgentRun()', context);
  await running;
  return { ms: performance.now() - start, calls, actions };
}
function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * p, lo = Math.floor(pos);
  return Math.round((sorted[lo] + (sorted[Math.ceil(pos)] - sorted[lo]) * (pos - lo)) * 10) / 10;
}
(async () => {
  const results = [];
  for (const item of [...cases, { name: 'interrupt', steps: cases[0].steps }]) {
    for (const [version, code] of [['previous', previous], ['current', source]]) {
      const samples = [];
      for (let i = 0; i < runs; i++) samples.push(await execute(code, item, item.name === 'interrupt'));
      results.push({ task: item.name, version, medianMs: percentile(samples.map(x => x.ms), .5),
        p95Ms: percentile(samples.map(x => x.ms), .95), callsPerRun: samples.reduce((n, x) => n + x.calls, 0) / runs,
        actionsPerRun: samples.reduce((n, x) => n + x.actions, 0) / runs });
    }
  }
  const report = { scope: 'Local scripted model and tool fixtures, no live inference or desktop actions.',
    runs, simulatedModelDelayMs: delay, results };
  const dir = path.join(root, 'work'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'execution-benchmark.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
