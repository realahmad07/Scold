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
