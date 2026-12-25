'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeOffice, compareOfficeReports } = require('../benchmarks/office-summary');

test('Office timings use independently verified results and retain failure counts', () => {
  const [word, excel, powerpoint] = summarizeOffice([
    {kind:'word',passed:true,savedPackageVerified:true,firstActionMs:10,taskMs:20,ms:30},
    {kind:'word',passed:true,savedPackageVerified:false,firstActionMs:100,taskMs:200,ms:300},
    {kind:'excel',passed:false,savedPackageVerified:false}
  ]);
  assert.equal(word.attempts,2);
  assert.equal(word.verified,1);
  assert.equal(word.taskP95Ms,20);
  assert.equal(excel.attempts,1);
  assert.equal(excel.taskMedianMs,null);
  assert.equal(powerpoint.attempts,0);
});

test('Office comparison matches cases and separates machines and revisions', () => {
  const row = {kind:'word',caseIndex:1,passed:true,savedPackageVerified:true,taskMs:20};
  const a = {schemaVersion:1,machine:'a',revision:'one',rows:[row,{...row,caseIndex:2}]};
  const b = {schemaVersion:1,machine:'b',revision:'two',rows:[{...row,taskMs:40}]};
  const result = compareOfficeReports([a,b]);
  assert.equal(result.sharedCases,1);
  assert.equal(result.distinctMachineLabels,2);
  assert.deepEqual(result.groups.map(g => g.summary[0].taskMedianMs),[20,40]);
  assert.throws(() => compareOfficeReports([a,{...b,rows:[{...row,caseIndex:3}]}]), /shared/);
  assert.throws(() => compareOfficeReports([{...a,schemaVersion:0}]), /version/);
});
