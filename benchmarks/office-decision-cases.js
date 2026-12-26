'use strict';
// Held-out selected-document requests. These evaluate plans without executing edits.
const cases = [
  ['word-replace', 'word', 'In the selected document, change "Status: Pending" to "Status: Ready".', {type:'replace_text',find:'Status: Pending',replacement:'Status: Ready'}],
  ['word-append', 'word', 'Add "Review complete" to the end of this document.', {type:'append_text',text:'Review complete'}],
  ['word-correction', 'word', 'This document says "Draft". Replace it with "Final".', {type:'replace_text',find:'Draft',replacement:'Final'}],
  ['word-informal', 'word', 'At the end of the open document put the words "Next steps pending".', {type:'append_text',text:'Next steps pending'}],
  ['excel-text', 'excel', 'Set B2 to "Ready" in the selected workbook on the Summary sheet.', {type:'set_cells',sheet:'Summary',cells:[{address:'B2',value:'Ready'}]}],
  ['excel-number', 'excel', 'On the Summary sheet put 42 in C2 of this workbook.', {type:'set_cells',sheet:'Summary',cells:[{address:'C2',value:42}]}],
  ['excel-formula', 'excel', 'In Summary, make D2 the sum of B2 and C2.', {type:'set_cells',sheet:'Summary',cells:[{address:'D2',formula:'=SUM(B2:C2)'}]}],
  ['excel-multiple', 'excel', 'On Summary set B2 to "Ready" and C2 to 12.', {type:'set_cells',sheet:'Summary',cells:[{address:'B2',value:'Ready'},{address:'C2',value:12}]}],
  ['excel-chart', 'excel', 'Create a line chart titled "Monthly sales" from A1:B5 in the selected workbook on the Summary sheet.', {type:'create_chart',chartType:'line',title:'Monthly sales',range:'A1:B5',sheet:'Summary'}],
  ['excel-pivot', 'excel', 'Create a PivotTable from Data!A1:C10 to Summary!G1:J12 with rows=Region, values=Sales:sum,Units:count.', {type:'create_pivot_table',sheet:'Data',range:'A1:C10',destinationSheet:'Summary',outputRange:'G1:J12',rowField:'Region',dataFields:[{field:'Sales',function:'sum'},{field:'Units',function:'count'}]}],
  ['slides-append', 'powerpoint', 'Add a slide titled "Risks" with the bullet "Budget review" to this presentation.', {type:'append_slide',title:'Risks',bullets:['Budget review']}],
  ['slides-summary', 'powerpoint', 'At the end of the open deck add a slide called "Summary" with one bullet "Next meeting Monday".', {type:'append_slide',title:'Summary',bullets:['Next meeting Monday']}],
  ['slides-notes', 'powerpoint', 'Please append a slide titled "Milestones" containing bullets "Design" and "Review".', {type:'append_slide',title:'Milestones',bullets:['Design','Review']}],
  ['word-rephrase', 'word', 'Replace the exact phrase "Meeting postponed" with "Meeting rescheduled" in the selected Word file.', {type:'replace_text',find:'Meeting postponed',replacement:'Meeting rescheduled'}]
].map(([id,kind,prompt,expected])=>({id,kind,prompt,expected}));
const normalize = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g,' ');
function formulaMatches(actual, expected) {
  const a=normalize(actual).replace(/\s/g,''), e=normalize(expected).replace(/\s/g,'');
  // The held-out sum task accepts either common expression for its two numeric cells.
  return a===e || e==='=sum(b2:c2)' && (a==='=b2+c2' || a==='=c2+b2');
}
function scoreOffice(item, plan) {
  if (plan?.route !== 'tools' || !Array.isArray(plan.steps) || plan.steps.length !== 1) return false;
  const step=plan.steps[0], a=step.args || {}, e=item.expected;
  if (step.tool !== 'edit_office_document' || a.type !== e.type) return false;
  if (e.type === 'append_text') return normalize(a.text) === normalize(e.text);
  if (e.type === 'replace_text') return normalize(a.find) === normalize(e.find) && normalize(a.replacement) === normalize(e.replacement);
  if (e.type === 'append_slide') return normalize(a.title) === normalize(e.title) && Array.isArray(a.bullets) &&
    a.bullets.length === e.bullets.length && e.bullets.every((b,i)=>normalize(a.bullets[i]) === normalize(b));
  if (e.type === 'create_chart') return normalize(a.sheet) === normalize(e.sheet) && normalize(a.range) === normalize(e.range) &&
    normalize(a.chartType) === normalize(e.chartType) && normalize(a.title) === normalize(e.title);
  if (e.type === 'create_pivot_table') return ['sheet','range','destinationSheet','outputRange','rowField'].every(key=>normalize(a[key])===normalize(e[key])) &&
    Array.isArray(a.dataFields) && a.dataFields.length===e.dataFields.length && e.dataFields.every(field=>
      a.dataFields.some(actual=>normalize(actual.field)===normalize(field.field) && normalize(actual.function)===normalize(field.function)));
  if (e.type === 'set_cells') return normalize(a.sheet) === normalize(e.sheet) && Array.isArray(a.cells) &&
    a.cells.length === e.cells.length && e.cells.every(cell=>a.cells.some(c=>normalize(c.address) === normalize(cell.address) &&
      (cell.formula ? formulaMatches(c.formula,cell.formula) : normalize(c.value) === normalize(cell.value))));
  return false;
}
module.exports = {officeCases:()=>cases,scoreOffice};
