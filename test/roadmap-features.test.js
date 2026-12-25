'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { planningSettings, isComplexTask, actionCount, distinctTargets } = require('../model-routing');
const { explicitMemory } = require('../memory-policy');
const { makeSuggestion } = require('../suggestions');
const { runParallelAnalysis, validateParallelWork } = require('../parallel-analysis');
const { workspacePath, readWorkspaceHistory, readWorkspaceNotes, saveWorkspaceResult, runSteps } = require('../cloud/computer-worker');

test('routing, memory and suggestions use bounded explicit inputs', () => {
  const settings = { provider: 'groq', model: 'main', roleModels: { groq: { deep: 'deep' } } };
  assert.equal(planningSettings(settings, 'Hello').model, 'main');
  assert.equal(planningSettings(settings, 'Compare two reports').model, 'deep');
  assert.equal(planningSettings(settings, 'Continue', { recovery: true }).model, 'deep');
  const compound = 'Open Excel, enter the monthly values, calculate totals, and save the workbook.';
  assert.equal(actionCount(compound), 4);
  assert.equal(distinctTargets('Read Gmail and update Excel'), 2);
  assert.equal(isComplexTask(compound), true);
  assert.equal(planningSettings(settings, 'Read Gmail and update Excel').model, 'deep');
  assert.equal(isComplexTask('Write the words Excel and Gmail in Notepad.'), false);
  assert.equal(isComplexTask('Open Chrome, click the result, then save the report.'), true);
  assert.equal(isComplexTask('Summarize this paragraph in one sentence.'), false);
  assert.equal(planningSettings(settings, 'Open Notepad').model, 'main');
  assert.deepEqual(explicitMemory('Correction: use short replies'), { kind: 'correction', text: 'use short replies' });
  assert.equal(explicitMemory('Open a file'), null);
  assert.equal(makeSuggestion('gmail', '{"messages":[{"id":"1"}]}').prompt.includes('Gmail'), true);
  assert.equal(makeSuggestion('gmail', '{"messages":[]}'), null);
});

test('parallel browser workers validate steps and honor dependencies', async () => {
  const tasks = [{ id: 'a', prompt: 'search', kind: 'browser', steps: [{ type: 'search', query: 'test' }] },
    { id: 'b', prompt: 'summarize', dependsOn: ['a'], kind: 'analysis' }];
  validateParallelWork(tasks);
  assert.throws(() => validateParallelWork([{ ...tasks[0], steps: [{ type: 'click' }] }, tasks[1]]));
  const results = await runParallelAnalysis(tasks, async (job, deps) => job.id + deps.length);
  assert.equal(results[1].result, 'b1');
});

test('cloud workspaces retain bounded results independently', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'scold-workspace-test-'));
  try {
    assert.throws(() => workspacePath('../other', base));
    await saveWorkspaceResult('research', 'job1', 'result', base);
    assert.equal((await readWorkspaceHistory(workspacePath('research', base)))[0].result, 'result');
    assert.deepEqual(await readWorkspaceHistory(workspacePath('other', base)), []);
    await runSteps([{ type: 'note', text: 'A useful finding' }, { type: 'history' }], { workspace: 'research', workspaceRoot: base });
    assert.equal((await readWorkspaceNotes(workspacePath('research', base)))[0].text, 'A useful finding');
  } finally { await fs.rm(base, { recursive: true, force: true }); }
});
