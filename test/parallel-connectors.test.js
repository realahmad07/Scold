'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { validateParallelWork, runParallelAnalysis } = require('../parallel-analysis');
const { validStep } = require('../plan-validation');

const tasks = [
  { id: 'mail', prompt: 'Read project mail', kind: 'connector', read: { name: 'gmail', query: 'project' } },
  { id: 'calendar', prompt: 'Read calendar', kind: 'connector', read: { name: 'gcalendar', query: 'today' } },
  { id: 'summary', prompt: 'Compare the findings', kind: 'analysis', dependsOn: ['mail', 'calendar'] }
];
test('connector workers only accept supported read requests', () => {
  const valid = items => validStep({ tool: 'parallel_work', args: { tasks: items } });
  assert.equal(valid(tasks), true);
  for (const read of [{ name: 'gmail', text: 'send' }, { name: 'unknown' },
    { name: 'gmeet', query: 'invalid' }, { name: 'gmail', activeOnly: true }]) {
    assert.equal(valid([{ ...tasks[0], read }, tasks[1]]), false);
  }
  assert.throws(() => validateParallelWork([{ ...tasks[0], read: { name: 'gmail', operation: 'write' } }, tasks[1]]));
});

test('mixed workers run concurrently, serialize sharing reviews, and pass results to dependents', async () => {
  const source = fs.readFileSync(require.resolve('../agent-tools'), 'utf8');
  const start = source.indexOf('async function runParallelWorkers('), end = source.indexOf('async function runAgentTask(', start);
  const events = [], run = { taskId: 'fixture', stopped: false };
  let reviewing = false, peak = 0, active = 0;
  const context = vm.createContext({ ScoldParallel: { validateParallelWork, runParallelAnalysis }, AbortController,
    window: { fluffy: {
      connectors: async (_method, name, operation) => {
        assert.equal(operation, 'read'); peak = Math.max(peak, ++active);
        await new Promise(resolve => setTimeout(resolve, 5)); active--; return name + ' result';
      },
      analyzeWorker: async ({ dependencies }) => { events.push('analysis'); return dependencies.map(d => d.result).join(' / '); }
    } },
    reviewObservation: async (_answer, content) => {
      assert.equal(reviewing, false); reviewing = true;
      await new Promise(resolve => setTimeout(resolve, 5)); events.push(content); reviewing = false; return true;
    }
  });
  vm.runInContext(source.slice(start, end), context);
  const result = await context.runParallelWorkers(tasks, 'Compare project activity', {}, 'provider', run);
  assert.equal(peak, 2);
  assert.equal(events.at(-1), 'analysis');
  assert.equal(result[2].result, 'gmail result / gcalendar result');
  assert.equal(run.workerIds.size, 0);
});

test('cancellation releases the coordinator even if a read has not returned', async () => {
  const controller = new AbortController();
  const work = runParallelAnalysis(tasks, () => new Promise(() => {}), controller.signal);
  controller.abort();
  await assert.rejects(work, /cancelled/);
});

test('declining a connector result prevents dependent analysis', async () => {
  const source = fs.readFileSync(require.resolve('../agent-tools'), 'utf8');
  const start = source.indexOf('async function runParallelWorkers('), end = source.indexOf('async function runAgentTask(', start);
  let analyzed = false;
  const context = vm.createContext({ ScoldParallel: { validateParallelWork, runParallelAnalysis }, AbortController,
    window: { fluffy: { connectors: async () => 'private result', analyzeWorker: async () => { analyzed = true; } } },
    reviewObservation: async () => false });
  vm.runInContext(source.slice(start, end), context);
  const result = await context.runParallelWorkers([tasks[0], { ...tasks[2], dependsOn: ['mail'] }],
    'Summarize mail', {}, 'provider', { taskId: 'fixture', stopped: false });
  assert.equal(result[0].ok, false);
  assert.equal(result[1].ok, false);
  assert.equal(analyzed, false);
});
