'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

test('Windows demonstration recorder is scoped to a selected app and returns no typed values', async () => {
  const handlers = new Map(), children = [];
  const source = { id:'window:123:0', name:'Workflow fixture' };
  const electron = {
    app:{ isPackaged:false },
    ipcMain:{ handle:(name, fn)=>handlers.set(name,fn), on:(name, fn)=>handlers.set(name,fn) },
    desktopCapturer:{ getSources:async()=>[source] },
    nativeImage:{}, screen:{ getAllDisplays:()=>[] }
  };
  const spawn = (_exe,args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
    child.stderr = new EventEmitter(); child.stderr.setEncoding = () => {};
    child.stdin = new EventEmitter(); child.stdin.destroyed = false; child.stdin.write = text=>{
      if (String(text).trim() === 'stop') setImmediate(()=>child.emit('close',0));
      return true;
    };
    child.kill = () => setImmediate(()=>child.emit('close',1));
    children.push({child,args});
    setImmediate(()=>child.stdout.emit('data','{"ready":true}\n'));
    return child;
  };
  const original = Module._load;
  let register;
  try {
    Module._load = function(name,parent,isMain) {
      if (name === 'electron') return electron;
      if (name === 'node:child_process') return { spawn };
      return original.call(this,name,parent,isMain);
    };
    delete require.cache[require.resolve('../desktop')];
    register = require('../desktop');
  } finally { Module._load = original; }
  register({ readSettings:()=>({provider:'groq'}), modelKey:async()=> 'test' });
  const sender = new EventEmitter(); sender.id = 7;
  const started = await handlers.get('fluffy:desktop:workflow-record-start')({sender},source.id);
  assert.match(children[0].args.join(' '),/--record-window 123/);
  await assert.rejects(handlers.get('fluffy:desktop:workflow-record-start')({sender},source.id),/Finish the current Windows workflow recording/);
  assert.equal(children.length,1);
  const child = children[0].child;
  child.stdout.emit('data', [
    {type:'field',name:'Reference',role:'Edit',automationId:'ref',value:'private typed content'},
    {type:'click',name:'Save',role:'Button',automationId:'save'},
    {type:'field',name:'Password',role:'Edit',automationId:'password',value:'secret'},
    {type:'field',name:'Billing',role:'Edit',automationId:'creditCardNumber',value:'private card data'}
  ].map(item=>JSON.stringify(item)).join('\n')+'\n');
  const result = await handlers.get('fluffy:desktop:workflow-record-stop')({sender},started.sessionId);
  assert.deepEqual(result.events,[
    {type:'field',name:'Reference',role:'Edit',automationId:'ref'},
    {type:'click',name:'Save',role:'Button',automationId:'save'}
  ]);
  assert.equal(JSON.stringify(result).includes('private typed content'),false);
  assert.equal(JSON.stringify(result).includes('secret'),false);
  await assert.rejects(handlers.get('fluffy:desktop:workflow-record-start')({sender},'screen:display-1'),/Choose a Windows app window/);
});
