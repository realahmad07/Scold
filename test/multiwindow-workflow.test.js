'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {appendWorkflow,validate,windowList,parameters}=require('../desktop-workflow');
const segment=(title,name='Reference')=>({kind:'windows',version:1,windowTitle:title,steps:[
  {type:'type',name,role:'Edit',parameter:'field_1'},
  {type:'click',name:'Next',role:'Button'}
]});
test('recorded segments retain window order and distinct field parameters',()=>{
  const workflow=appendWorkflow(segment('Word'),segment('Excel'));
  assert.equal(workflow.version,2);
  assert.deepEqual(windowList(workflow).map(w=>w.title),['Word','Excel']);
  assert.deepEqual(workflow.steps.map(s=>s.windowId),['window_1','window_1','window_2','window_2']);
  assert.deepEqual(parameters(workflow).map(p=>p.name),['field_1','field_1_2']);
  const back=appendWorkflow(workflow,{kind:'windows',version:1,windowTitle:'Word',steps:[{type:'click',name:'Done',role:'Button'}]});
  assert.equal(back.steps.at(-1).windowId,'window_1');
  assert.equal(back.windows.length,2);
});
test('multi-window workflows validate targets and preserve guided field reuse',()=>{
  const w=appendWorkflow(segment('Word'),segment('Excel'),{reuseParameters:true});
  assert.equal(parameters(w).length,1);
  assert.throws(()=>validate({...w,steps:[{...w.steps[0],windowId:'window_4'}]}),/valid window/);
  const withIndicator=validate({...w,expected:{windowId:'window_2',name:'Done',role:'Text'}});
  assert.equal(withIndicator.expected.windowId,'window_2');
  assert.throws(()=>validate({...w,expected:{windowId:'window_4',name:'Done',role:'Text'}}),/indicator/);
});
test('same-title windows require an explicit destination after being separated',()=>{
  const first=segment('Document'), second=segment('Document');
  const w=appendWorkflow(first,second,{newWindow:true});
  assert.equal(w.windows.length,2);
  assert.equal(w.steps.at(-1).windowId,'window_2');
  assert.throws(()=>appendWorkflow(w,second),/Choose which recorded window/);
  const extended=appendWorkflow(w,second,{targetWindowId:'window_1'});
  assert.equal(extended.steps.at(-1).windowId,'window_1');
});
