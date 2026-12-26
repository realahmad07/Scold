'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const workflow=require('../desktop-workflow');

test('replay dispatches each step to its chosen window and verifies the final window',async()=>{
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.value='';}
    append(...items){this.children.push(...items);}
    addEventListener(){}
    setAttribute(){}
    remove(){}
  }
  const ids=new Map(), document={
    getElementById:id=>{if(!ids.has(id)) ids.set(id,new Element(id));return ids.get(id);},
    createElement:tag=>new Element(tag),createTextNode:text=>({text})
  };
  class Option {constructor(text,value){this.text=text;this.value=value;}}
  const actions=[], discarded=[]; let done=false, serial=0;
  const fluffy={
    listDesktopTargets:async()=>({windows:[{id:'w',name:'Word'},{id:'x',name:'Excel'}]}),
    captureDesktopWindow:async id=>({captureId:String(++serial),name:id==='w'?'Word':'Excel',image:'local',
      width:400,height:300,elements:[{id:0,name:'Next',role:'Button',strictBackgroundSupported:true},
        ...(id==='x' && done?[{id:1,name:'Complete',role:'Text'}]:[])]}),
    discardDesktopPreview:id=>discarded.push(id),
    executeDesktopActions:async job=>{actions.push(job.sourceId);if(job.sourceId==='x') done=true;}
  };
  const answer=new Element('answer'), originalAppend=answer.append.bind(answer);
  answer.append=(...items)=>{
    originalAppend(...items);
    const form=items.find(x=>x.tag==='form');
    if(form) queueMicrotask(()=>{
      const selects=form.children.flatMap(x=>x.children || []).filter(x=>x.tag==='select');
      selects[0].value='w';selects[1].value='x';form.onsubmit({preventDefault(){}});
    });
  };
  const context=vm.createContext({document,Option,window:{fluffy},ScoldDesktopWorkflow:workflow,ScoldSkillInputs:require('../skill-inputs'),
    chooseRunAction:async()=>true,queueMicrotask,console,setTimeout});
  vm.runInContext(fs.readFileSync(require.resolve('../desktop-workflow-ui'),'utf8'),context);
  const w=workflow.appendWorkflow(
    {kind:'windows',version:1,windowTitle:'Word',steps:[{type:'click',name:'Next',role:'Button'}]},
    {kind:'windows',version:1,windowTitle:'Excel',steps:[{type:'click',name:'Next',role:'Button'}]});
  w.expected={windowId:'window_2',name:'Complete',role:'Text'};
  assert.equal(await context.runDesktopWorkflow(w,{},answer,'act',{stopped:false}),true);
  assert.deepEqual(actions,['w','x']);
  assert.equal(discarded.length,serial);
});
