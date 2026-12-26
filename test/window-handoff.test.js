'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {suggestWindow}=require('../window-targets');
const {parseDesktopDecision}=require('../desktop-decision');
const DesktopActions=require('../desktop-actions');
test('window suggestions require a unique matching app title and never choose a display',()=>{
  const windows=[{id:'screen:1',name:'Entire display'},{id:'window:1',name:'Budget - Excel'},
    {id:'window:2',name:'Notes - Word'}];
  assert.equal(suggestWindow(windows,'Excel'),'window:1');
  assert.equal(suggestWindow(windows,'Entire display'),'');
  assert.equal(suggestWindow([...windows,{id:'window:3',name:'Other - Excel'}],'Excel'),'');
});
test('handoffs require a named next window and contain no input actions',()=>{
  const raw=JSON.stringify({status:'handoff',nextApp:'Excel',summary:'Data copied',actions:[]});
  assert.equal(parseDesktopDecision(raw).nextApp,'Excel');
  assert.throws(()=>parseDesktopDecision('{"status":"handoff","actions":[]}'));
  assert.throws(()=>parseDesktopDecision('{"status":"handoff","nextApp":"Excel","actions":[{}]}'));
});
test('common application shortcuts are supported',()=>{
  for(const key of ['CTRL+D','CTRL+SHIFT+S','ALT+F8','F2','CTRL+ARROWDOWN'])
    assert.equal(DesktopActions.validateActions([{type:'key',key}],800,600)[0].key,key);
  assert.throws(()=>DesktopActions.validateActions([{type:'key',key:'CTRL+ALT+DEL'}],800,600));
});
test('handoff retains progress and requires fresh window consent',async()=>{
  const text=fs.readFileSync(path.join(__dirname,'..','screen-agent.js'),'utf8');
  const resume=text.match(/async function resumeScreenOnTarget\([\s\S]*?\n\}/)[0];
  const handoff=text.match(/async function handoffScreenTask\([\s\S]*?\n\}/)[0];
  const invalidate=text.match(/function invalidateScreenRound\([\s\S]*?\n\}/)[0];
  const calls=[], context=vm.createContext({
    activeScreenTask:null, $:()=>({checked:true}),
    saveScreenTaskCheckpoint:(t,state)=>calls.push(['save',state]),
    startDesktopRoute:async(...args)=>calls.push(['select',...args]),
    previewScreenRound:async t=>calls.push(['preview',t.sourceId]),
    pauseForManualControl:()=>calls.push(['pause'])
  });
  vm.runInContext(invalidate+'\n'+resume+'\n'+handoff,context);
  const task={text:'Copy notes into Excel',mode:'act',progress:['Copied notes'],shareSession:true,answer:{}};
  await context.handoffScreenTask(task,'Excel','Notes copied','Selected totals: 12, 15');
  assert.equal(task.handoffContext,'Selected totals: 12, 15');
  assert.equal(task.paused,true);assert.equal(task.shareSession,false);
  assert.equal(calls[0][1],'handoff');assert.equal(calls[1][0],'select');
  await context.resumeScreenOnTarget(task,'window:123');
  assert.equal(task.sourceId,'window:123');assert.equal(task.shareSession,false);
  assert.equal(task.paused,false);assert.equal(task.progress[0],'Copied notes');
  assert.equal(calls.at(-1)[0],'preview');
});
