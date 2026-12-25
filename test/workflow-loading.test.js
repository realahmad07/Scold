'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {waitForControl}=require('../desktop-workflow');
test('workflow waits for a newly rendered control without repeating an action',async()=>{
  const step={role:'Button',name:'Next'}; let elements=[], refreshes=0;
  const found=await waitForControl(step,()=>elements,async()=>{if (++refreshes===2) elements=[{id:1,role:'Button',name:'Next'}];},()=>false,async()=>{});
  assert.equal(found.id,1); assert.equal(refreshes,2);
});
test('workflow stops on ambiguity and cancellation',async()=>{
  const step={role:'Button',name:'Next'}; let refreshes=0;
  await assert.rejects(waitForControl(step,()=>[{role:'Button',name:'Next'},{role:'Button',name:'Next'}],async()=>{refreshes++;},()=>false,async()=>{}),/ambiguous/);
  let stopped=false;
  const result=await waitForControl(step,()=>[],async()=>{refreshes++;},()=>stopped,async()=>{stopped=true;});
  assert.equal(result,null); assert.equal(refreshes,0);
});
