'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const policy = require('../decision-policy');
const source = fs.readFileSync(path.join(__dirname,'..','agent-tools.js'),'utf8');
const restore = source.match(/async function restoreAgentTaskCheckpoint\(\)[\s\S]*?\n\}/)[0];
function harness(checkpoint, fromDisk = false) {
  const calls = [], thread = { querySelector: () => null, append: () => {} };
  const context = vm.createContext({
    activeSpaceId:'personal', activeAgentRun:null, resumedAgentTaskIds:new Set(),
    ScoldDecisionPolicy:policy, CSS:{escape:String},
    taskCheckpointKey:()=> 'checkpoint',
    localStorage:{getItem:()=> fromDisk ? null : JSON.stringify(checkpoint)},
    window:{fluffy:{agentState:async()=>({jobs:[checkpoint]})}},
    document:{createElement:()=>({dataset:{}})},
    $: selector => selector === '#agent-thread' ? thread : {classList:{add(){}}},
    runAgentTask:(...args)=>calls.push(['resume',...args]),
    addResumeTaskControl:(...args)=>calls.push(['review',...args]), clearAgentTaskCheckpoint:()=>{}
  });
  vm.runInContext(restore,context);
  return {calls, run:()=>vm.runInContext('restoreAgentTaskCheckpoint()',context)};
}
test('only completed read-only work auto-resumes after restart', async () => {
  const read = policy.ledgerEntry({tool:'browser_search',args:{query:'museum'}},'completed');
  const write = policy.ledgerEntry({tool:'write_folder_file',args:{name:'a',content:'x'}},'uncertain');
  const base = {id:'task',taskId:'task',kind:'task',version:1,prompt:'Find hours',spaceId:'personal',
    mode:'act',state:'planning',updatedAt:Date.now(),ledger:[read]};
  const safe = harness(base,true); await safe.run(); assert.equal(safe.calls[0][0],'resume');
  for (const change of [{ledger:[write]},{state:'executing'},{mode:'ask'},{currentStep:'Writing'}]) {
    const h = harness({...base,...change}); await h.run(); assert.equal(h.calls[0][0],'review');
  }
});
test('low confidence actions require more evidence', () => {
  const decision = {confidence:'low'};
  assert.equal(policy.assessPlan({decision,steps:[{tool:'write_folder_file',args:{name:'a',content:'x'}}]}).accepted,false);
  assert.equal(policy.assessPlan({decision,steps:[{tool:'browser_search',args:{query:'x'}}]}).accepted,true);
});
