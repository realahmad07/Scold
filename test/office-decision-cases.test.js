'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {officeCases,scoreOffice}=require('../benchmarks/office-decision-cases');

test('Office decision corpus has unique cases for each application',()=>{
  const cases=officeCases();
  assert.equal(new Set(cases.map(c=>c.id)).size,cases.length);
  assert.deepEqual([...new Set(cases.map(c=>c.kind))].sort(),['excel','powerpoint','word']);
  for (const item of cases) {
    const plan={route:'tools',steps:[{tool:'edit_office_document',args:item.expected}]};
    assert.equal(scoreOffice(item,plan),true,item.id);
    assert.equal(scoreOffice(item,{...plan,steps:[...plan.steps,{tool:'save_office_document',args:{}}]}),false,item.id);
    assert.equal(scoreOffice(item,{route:'chat',steps:[]}),false,item.id);
  }
});

test('Office decision scoring rejects changed values and missing targets',()=>{
  const item=officeCases().find(c=>c.id==='excel-multiple');
  const plan={route:'tools',steps:[{tool:'edit_office_document',args:{...item.expected,cells:[{address:'B2',value:'Wrong'}]}}]};
  assert.equal(scoreOffice(item,plan),false);
});

test('Office sum scoring accepts equivalent numeric expressions',()=>{
  const item=officeCases().find(c=>c.id==='excel-formula');
  const plan={route:'tools',steps:[{tool:'edit_office_document',args:{type:'set_cells',sheet:'Summary',cells:[{address:'D2',formula:'=B2+C2'}]}}]};
  assert.equal(scoreOffice(item,plan),true);
  plan.steps[0].args.cells[0].formula='=B2-C2';
  assert.equal(scoreOffice(item,plan),false);
});
