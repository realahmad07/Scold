'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { goalClauses, uncoveredClauses } = require('../goal-coverage');
const { parseDesktopVerification, verifyToolOutcome } = require('../outcome-verification');
const { assessPlan, ledgerEntry, cleanLedger } = require('../decision-policy');
const desktop = require('../desktop-workflow');
const { windowsCases } = require('../benchmarks/windows-cases');
const { cases: decisionCases, sample: sampleDecisionCases, score } = require('../benchmarks/decision-cases');

test('multi-outcome verification requires evidence for each requested clause', async () => {
  const goal = 'Open the report then save the summary';
  assert.deepEqual(goalClauses(goal), ['Open the report','save the summary']);
  const check = {criterion:'Open the report',goalQuote:'Open the report',satisfied:true,evidence:'Report window is open',
    observationIndex:0,quote:'Report window is open'};
  const raw = {complete:true,checks:[check]};
  assert.equal(parseDesktopVerification(JSON.stringify(raw),goal).complete,false);
  assert.deepEqual(uncoveredClauses(goal,[check]),['save the summary']);
  raw.checks.push({criterion:'Save the summary',goalQuote:'save the summary',satisfied:true,
    evidence:'Summary saved successfully',observationIndex:1,quote:'Summary saved successfully'});
  assert.equal(parseDesktopVerification(JSON.stringify(raw),goal).complete,true);
  const result = await verifyToolOutcome({},'',goal,['Report window is open','Summary saved successfully'],null,async()=>JSON.stringify(raw));
  assert.equal(result.complete,true);
});
test('uncertain writes block changed payloads to the same destination after reload', () => {
  const first = {tool:'write_folder_file',args:{name:'Report.txt',content:'first'}};
  const changed = {tool:'write_folder_file',args:{name:'report.txt',content:'second'}};
  const ledger = cleanLedger([ledgerEntry(first,'uncertain')]);
  assert.equal(assessPlan({steps:[changed]},ledger).accepted,false);
  assert.equal(assessPlan({steps:[{...changed,args:{...changed.args,name:'Other.txt'}}]},ledger).accepted,true);
  assert.equal(assessPlan({steps:[changed]},cleanLedger([ledgerEntry(first,'completed')])).accepted,true);
});
test('transient reads can retry once after reload and writes cannot', () => {
  const read = { tool: 'connector_read', args: { name: 'gcalendar' } };
  const failed = ledgerEntry(read, 'failed', true);
  assert.equal(assessPlan({ steps: [read] }, cleanLedger([failed])).accepted, true);
  assert.equal(require('../decision-policy').canRetryStep(read, [failed]), true);
  assert.equal(require('../decision-policy').canRetryStep(read, [failed, failed]), false);
  assert.equal(assessPlan({ steps: [read] }, cleanLedger([failed, failed])).accepted, false);
  assert.equal(assessPlan({ steps: [read] }, [ledgerEntry(read, 'failed')]).accepted, false);
  const write = { tool: 'write_folder_file', args: { name: 'notes.txt', content: 'text' } };
  const writeFailure = ledgerEntry(write, 'failed', true);
  assert.equal(writeFailure.retryable, undefined);
  assert.equal(assessPlan({ steps: [write] }, [writeFailure]).accepted, false);
});
test('Windows workflows resolve unique fresh controls and keep values out of saved steps', () => {
  const control = {id:4,name:'Reference field',role:'Edit',automationId:'ref',enabled:true};
  const step = desktop.fromControl(control,'type','reference');
  const w = desktop.validate({kind:'windows',version:1,windowTitle:'Fixture',steps:[step],
    expected:{name:'Saved',role:'Text'}});
  assert.equal(JSON.stringify(w).includes('private-value'),false);
  assert.deepEqual(desktop.actionFor(step,[control],{reference:'private-value'}),
    {type:'uia_type',elementId:4,expectedName:'Reference field',text:'private-value'});
  assert.deepEqual(desktop.actionFor(step,[{...control,id:7,name:'Reference'}],{reference:'private-value'}),
    {type:'uia_type',elementId:7,expectedName:'Reference',text:'private-value'});
  assert.deepEqual(desktop.parameters(w),[{name:'reference',label:'Reference field'}]);
  assert.throws(()=>desktop.actionFor(step,[control,{...control,id:5}],{reference:'x'}),/ambiguous/);
  assert.throws(()=>desktop.actionFor(step,[{...control,id:5,name:'Reference A'},{...control,id:6,name:'Reference B'}],{reference:'x'}),/ambiguous/);
  assert.deepEqual(desktop.actionFor(step,[{...control,id:8,automationId:'changed'}],{reference:'private-value'}),
    {type:'uia_type',elementId:8,expectedName:'Reference field',text:'private-value'});
  assert.throws(()=>desktop.actionFor(step,[],{reference:'x'}),/not found/);
  assert.throws(()=>desktop.fromControl({...control,name:'Password'},'type','value'),/non-sensitive/);
  assert.throws(()=>desktop.actionFor(step,[control],{}),/Provide/);
  assert.equal(desktop.needsReview({name:'Submit form'}),true);
});
test('Windows workflows can explicitly skip an absent conditional control but still fail required steps', () => {
  const optional = desktop.validate({kind:'windows',version:1,windowTitle:'Fixture',steps:[
    {type:'click',name:'Dismiss tip',role:'Button',optional:true},
    {type:'click',name:'Save',role:'Button'}
  ]});
  assert.equal(optional.steps[0].optional,true);
  assert.equal(optional.steps[1].optional,undefined);
  assert.equal(desktop.shouldSkipMissing(optional.steps[0],null),true);
  assert.equal(desktop.shouldSkipMissing(optional.steps[1],null),false);
  assert.equal(desktop.shouldSkipMissing(optional.steps[0],{id:1}),false);
  assert.throws(()=>desktop.validate({kind:'windows',version:1,windowTitle:'Fixture',steps:[
    {type:'click',name:'Dismiss tip',role:'Button',optional:'yes'}
  ]}),/true or false/);
});
test('Windows demonstration recording keeps control events and parameter names but never field values', () => {
  const workflow = desktop.recordedDesktopWorkflow('Fixture App', [
    {type:'field',name:'Reference field',role:'Edit',automationId:'ref',value:'private typed text'},
    {type:'click',name:'Save',role:'Button',automationId:'save'},
    {type:'field',name:'Password',role:'Edit',automationId:'password',value:'do not keep'},
    {type:'field',name:'Secure entry',role:'Edit',automationId:'creditCardNumber',value:'do not keep'},
    {type:'click',name:'Save',role:'Button',automationId:'save'}
  ]);
  assert.deepEqual(workflow.steps, [
    {type:'type',name:'Reference field',role:'Edit',parameter:'field_1',automationId:'ref'},
    {type:'click',name:'Save',role:'Button',automationId:'save'},
    {type:'click',name:'Save',role:'Button',automationId:'save'}
  ]);
  assert.equal(JSON.stringify(workflow).includes('private'),false);
  assert.equal(JSON.stringify(workflow).includes('do not keep'),false);
});
test('decision benchmark covers held-out routes and grades tool arguments', () => {
  const items=decisionCases();
  assert.equal(items.length,240);
  assert.equal(new Set(items.map(x=>x.route)).size,3);
  const search=items.find(x=>x.id==='search-01');
  assert.equal(score(search,{route:'tools',steps:[{tool:'browser_search',args:{query:'community urban gardens'}}]}),true);
  assert.equal(score(search,{route:'tools',steps:[{tool:'browser_start',args:{browser:'chrome'}},{tool:'browser_search',args:{query:'urban gardens',site:'web',browser:'chrome'}}]}),true);
  assert.equal(score(search,{route:'tools',steps:[{tool:'browser_search',args:{query:'space flight'}}]}),false);
  assert.equal(score(search,{route:'tools',steps:[{tool:'browser_search',args:{query:'urban gardens'}},{tool:'write_folder_file',args:{name:'wrong.txt'}}]}),false);
  assert.match(items.find(x=>x.id==='search-03').prompt,/British Library opening hours/);
  assert.match(items.find(x=>x.id==='research-03').prompt,/British Library opening hours/);
  const vague=items.find(x=>x.id==='vague-01');
  assert.equal(score(vague,{route:'chat',reply:'Which app should I open?',steps:[]}),true);
  assert.equal(score(vague,{route:'desktop',reply:'Opening the last app.',steps:[]}),false);
});
test('decision samples rotate to distinct topics while preserving every task family', () => {
  const first = sampleDecisionCases(16), second = sampleDecisionCases(16, 16);
  assert.equal(first.length, 16);
  assert.equal(second.length, 16);
  assert.deepEqual(first.map(item => item.id), decisionCases().slice(0,16).map(item => item.id));
  assert.deepEqual(second.map(item => item.id), decisionCases().slice(16,32).map(item => item.id));
  assert.equal(first.some(item => second.some(other => other.id === item.id)), false);
  assert.equal(new Set(second.map(item => item.id.split('-')[0])).size, 16);
});
test('Windows corpus covers direct and review paths with and without attachment', () => {
  const cases = windowsCases(240);
  assert.equal(new Set(cases.map(c=>c.id)).size,240);
  assert.equal(new Set(cases.map(c=>String(c.reviewed)+c.attachment)).size,4);
});
