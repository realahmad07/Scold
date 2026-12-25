'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {desktopWaitDelay,waitForDesktopRefresh}=require('../desktop-wait');
const {parseDesktopDecision}=require('../desktop-decision');

test('loading waits are bounded and cannot contain actions',()=>{
  assert.deepEqual([0,1,2,3].map(desktopWaitDelay),[1000,2000,4000,0]);
  assert.equal(parseDesktopDecision('{"status":"wait","actions":[]}').status,'wait');
  assert.throws(()=>parseDesktopDecision('{"status":"wait","actions":[{"type":"click"}]}'));
});
test('loading refresh stops promptly on redirect or stop',async()=>{
  const task={pendingDirections:[]}; let sleeps=0;
  assert.equal(await waitForDesktopRefresh(task,4000,async()=>{ if (++sleeps===2) task.pendingDirections.push('new goal'); }),false);
  assert.equal(sleeps,2);
  assert.equal(await waitForDesktopRefresh({stopped:true},1000,async()=>assert.fail()),false);
  let elapsed=0;
  assert.equal(await waitForDesktopRefresh({},1000,async ms=>{elapsed+=ms;}),true);
  assert.equal(elapsed,1000);
});
