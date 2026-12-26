'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {appendWorkflow,validate,windowList,parameters,executionSteps}=require('../desktop-workflow');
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
test('bounded repeat groups expand safely and remap their windows and parameters',()=>{
  const first={kind:'windows',version:1,windowTitle:'Word',steps:[{type:'type',name:'Title',role:'Edit',parameter:'field_1'}]};
  const second={kind:'windows',version:1,windowTitle:'Excel',steps:[{type:'repeat',count:3,steps:[
    {type:'click',name:'Next page',role:'Button',optional:true},
    {type:'type',name:'Note',role:'Edit',parameter:'field_1'}
  ]}]};
  const workflow=appendWorkflow(first,second);
  assert.deepEqual(windowList(workflow).map(w=>w.title),['Word','Excel']);
  assert.equal(workflow.steps[1].steps[0].windowId,'window_2');
  assert.equal(workflow.steps[1].steps[1].parameter,'field_1_2');
  assert.deepEqual(parameters(workflow),[{name:'field_1',label:'Title'},{name:'field_1_2',label:'Note'}]);
  const expanded=executionSteps(workflow);
  assert.equal(expanded.length,7);
  assert.deepEqual(expanded.slice(1).map(s=>s.repeatIndex),[1,1,2,2,3,3]);
  assert.equal(expanded.at(-1).repeatCount,3);
  assert.throws(()=>validate({...second,steps:[{...second.steps[0],count:11}]}),/count from 1 to 10/);
  assert.throws(()=>validate({...second,steps:[{type:'repeat',count:10,steps:Array(10).fill({type:'click',name:'Next',role:'Button'})},
    ...Array(31).fill({type:'click',name:'Save',role:'Button'})]}),/40 expanded actions/);
  assert.throws(()=>validate({...second,steps:[{type:'repeat',count:2,steps:[{type:'repeat',count:2,steps:[{type:'click',name:'Next',role:'Button'}]}]}]}),/named, non-sensitive/);
});
