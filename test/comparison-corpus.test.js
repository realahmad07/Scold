'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeCases, verifyOutput, summarizeComparison } = require('../benchmarks/comparison-corpus');
const { renderArtifact } = require('../artifacts');

test('Office comparison verifies saved edits and rejects unchanged inputs', async () => {
  const cases = makeCases(2);
  assert.equal(cases.length,6);
  for (const item of cases) {
    const original = await renderArtifact(item.artifact,item.ext);
    assert.equal(await verifyOutput(item,original),false,item.id + ' original');
    const edited = structuredClone(item.artifact);
    if (item.kind === 'word') edited.body = item.operation === 'append' ? edited.body + '\n' + item.expected : item.expected;
    else if (item.kind === 'excel') edited.rows[1][item.cell === 'B2' ? 1 : 2] = item.cell === 'C2' ? Number(item.expected) : item.expected;
    else edited.slides.push({title:item.expected,bullets:[item.bullet]});
    assert.equal(await verifyOutput(item,await renderArtifact(edited,item.ext)),true,item.id + ' edited');
  }
});
test('comparison counts verified outcomes and excludes missing timing', () => {
  const summary = summarizeComparison([{status:'completed',verified:true,firstActionMs:5,elapsedMs:20,interventions:1},
    {status:'completed',verified:false,firstActionMs:1,elapsedMs:2},{status:'not-run'}]);
  assert.equal(summary.cases,3);
  assert.equal(summary.verified,1);
  assert.equal(summary.taskMedianMs,20);
  assert.equal(summary.interventions,1);
  assert.throws(() => makeCases(81), /cases/);
});
