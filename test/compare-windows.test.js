'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compareWindowsReports } = require('../benchmarks/compare-windows');

function report(overrides = {}) {
  return { fixture:'winforms', controlMode:'strict', dispatchMode:'batch', machine:'pc1', revision:'abc',
    os:'windows', cpu:'fixture', rows:[{id:'a',passed:true,elapsedMs:10,firstActionMs:3,retries:0}], ...overrides };
}
test('Windows comparison separates revisions and uses shared cases', () => {
  const result = compareWindowsReports([report(), report({revision:'def',rows:[
    {id:'a',passed:false,elapsedMs:20,firstActionMs:null,retries:1}, {id:'b',passed:true,elapsedMs:5}
  ]})]);
  assert.equal(result.sharedCases, 1);
  assert.equal(result.distinctMachineLabels, 1);
  assert.deepEqual(result.summary.map(x => [x.revision,x.samples,x.passed,x.medianMs]),
    [['abc',1,1,10],['def',1,0,20]]);
});
test('Windows comparison rejects incompatible modes and empty intersections', () => {
  assert.throws(() => compareWindowsReports([report(),report({controlMode:'foreground'})]), /modes/);
  assert.throws(() => compareWindowsReports([report(),report({dispatchMode:'per-action'})]), /modes/);
  assert.throws(() => compareWindowsReports([report(),report({fixture:'wpf'})]), /fixture/);
  assert.throws(() => compareWindowsReports([report(),report({machine:'pc2',rows:[{id:'b'}]})]), /shared/);
  assert.throws(() => compareWindowsReports([null]), /report/);
});
