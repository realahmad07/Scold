'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {selectedOfficePlan}=require('../office-fast-plan');
const {validatePlan}=require('../plan-validation');
test('fully specified selected Office edits produce valid direct plans',()=>{
  const cases=[
    ['word','In the selected document, change "Status: Pending" to "Status: Ready".',{type:'replace_text',find:'Status: Pending',replacement:'Status: Ready'}],
    ['word','Add "Review complete" to the end of this document.',{type:'append_text',text:'Review complete'}],
    ['excel','Set B2 to "Ready" in the selected workbook on the Summary sheet.',{type:'set_cells',sheet:'Summary',cells:[{address:'B2',value:'Ready'}]}],
    ['excel','Set C2 to 42 in the workbook on the Summary sheet.',{type:'set_cells',sheet:'Summary',cells:[{address:'C2',value:42}]}],
    ['excel','Create a line chart titled "Monthly sales" from A1:B5 in the selected workbook on the Summary sheet.',{type:'create_chart',chartType:'line',title:'Monthly sales',range:'A1:B5',sheet:'Summary'}],
    ['excel','Create a PivotTable from Data!A1:C10 to Summary!G1:J12 with rows=Region, values=Sales:sum,Units:count.',{type:'create_pivot_table',sheet:'Data',range:'A1:C10',destinationSheet:'Summary',outputRange:'G1:J12',rowField:'Region',dataFields:[{field:'Sales',function:'sum'},{field:'Units',function:'count'}]}],
    ['powerpoint','Add a slide titled "Risks" with the bullet "Budget review" to this presentation.',{type:'append_slide',title:'Risks',bullets:['Budget review']}]
  ];
  for (const [kind,prompt,expected] of cases) {
    const plan=selectedOfficePlan(prompt,kind);
    assert.deepEqual(validatePlan(JSON.stringify(plan)).steps[0].args,expected);
  }
});
test('unclear, compound and mismatched edits fall back to planning',()=>{
  assert.equal(selectedOfficePlan('Change the status and save the document.','word'),null);
  assert.equal(selectedOfficePlan('Add "Done" to the end of this document and save.','word'),null);
  assert.equal(selectedOfficePlan('Add "Done" to the end of this document.','excel'),null);
  assert.equal(selectedOfficePlan('Set B2 to "Ready" in the selected workbook on the Summary sheet.','word'),null);
});
test('chart edits require a bounded range and supported chart type',()=>{
  const valid={type:'create_chart',sheet:'Summary',range:'A1:B5',chartType:'line',title:'Monthly sales'};
  const plan={route:'tools',reply:'Create a chart.',steps:[{tool:'edit_office_document',args:valid}],continue:false};
  assert.deepEqual(validatePlan(JSON.stringify(plan)).steps[0].args,valid);
  for (const invalid of [
    {...valid,chartType:'scatter'},
    {...valid,range:'A1:B5,C1:C5'},
    {...valid,title:''}
  ]) {
    assert.throws(()=>validatePlan(JSON.stringify({...plan,steps:[{tool:'edit_office_document',args:invalid}]})));
  }
  assert.doesNotThrow(()=>validatePlan(JSON.stringify({...plan,steps:[{tool:'edit_office_document',args:{...valid,range:'a1:b5'}}]})));
});
test('PivotTable fast plans require explicit source, output area, row field, and supported values',()=>{
  const expected={type:'create_pivot_table',sheet:'Data',range:'A1:C10',destinationSheet:'Summary',outputRange:'G1:J12',rowField:'Region',dataFields:[{field:'Sales',function:'sum'},{field:'Units',function:'count'}]};
  const plan=selectedOfficePlan('Create a PivotTable from Data!A1:C10 to Summary!G1:J12 with rows=Region, values=Sales:sum,Units:count.','excel');
  assert.deepEqual(validatePlan(JSON.stringify(plan)).steps[0].args,expected);
  assert.equal(selectedOfficePlan('Create a PivotTable from Data!A1:C10 with rows=Region and values=Sales:sum.','excel'),null);
  assert.equal(selectedOfficePlan('Create a PivotTable from Data!A1:C10 to Summary!G1:J12 with rows=Region, values=Sales:median.','excel'),null);
  for (const invalid of [
    {...expected,range:'A1:C10, E1:E10'},
    {...expected,outputRange:'G1'},
    {...expected,dataFields:[{field:'Sales',function:'median'}]},
    {...expected,dataFields:[]}
  ]) {
    assert.throws(()=>validatePlan(JSON.stringify({route:'tools',reply:'Create PivotTable.',steps:[{tool:'edit_office_document',args:invalid}],continue:false})));
  }
});
