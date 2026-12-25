'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const app = read('app.js');
const sessions = read('sessions.js');
const html = read('index.html');

function element() {
  const classes = new Set();
  return {
    children: [], hidden: false, value: '', style: {}, open: false, textContent: '',
    classList: { add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x) },
    replaceChildren(...nodes) { this.children = nodes; },
    append(...nodes) { this.children.push(...nodes); },
    close() { this.open = false; },
    showModal() { this.open = true; },
    focus() { this.focused = true; }
  };
}
function harness(seed = {}) {
  const map = new Map(Object.entries(seed));
  const storage = {
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k,v) { map.set(String(k),String(v)); },
    removeItem(k) { map.delete(k); }
  };
  const ids = ['history-dialog','history-list','history-open','history-close','new-conversation',
    'clear-all-chats','history-actions','clear-history-confirmation','clear-chats-cancel',
    'clear-chats-confirm','agent-thread','welcome-panel','agent-input','activity-list'];
  const els = new Map(ids.map(id => [id,element()]));
  els.get('clear-history-confirmation').hidden = true;
  const ctx = {
    localStorage:storage, document:{createElement:element},
    chatStorage(action) { if (action === 'clearChats') return true; throw new Error('Unexpected action'); },
    legacyChatKeys() { return [...map.keys()].filter(k => k === 'fluffy-conversation' || k === 'fluffy-archives' || k.startsWith('fluffy-conversation:')); },
    $:sel=>els.get(sel.replace(/^#/,'') )||null,
    snapshotThread:()=>[{role:'user',content:'Saved message',artifacts:[]}],
    conversationStorageKey:()=> 'fluffy-conversation:personal',
    restoreThread(){}, persistAgentThread(){}, renderActivity(){ctx.activityRendered=true;},
    activeAgentRun:null, activeScreenTask:null, isSubmittingTask:false,
    activeSpaceId:'personal', activeSpace:()=>({name:'Personal'}), spaces:[{id:'personal',name:'Personal'}],
    saveSpaces(){}, setAgentMood(){}, toast(m){ctx.lastToast=m;},
    Date, Math, String, Set, JSON
  };
  vm.createContext(ctx);
  vm.runInContext(sessions,ctx,{filename:'sessions.js'});
  return {ctx,els,map};
}

test('busy submit leaves the composer text and saved draft untouched',()=>{
  const submit=app.match(/\$\('#agent-form'\)\.addEventListener\('submit',[\s\S]*?\n\}\);/)?.[0]||'';
  const guard=submit.indexOf('if (isSubmittingTask || activeAgentRun || activeScreenTask)');
  const clear=submit.lastIndexOf("input.value = ''");
  const send=submit.indexOf('void sendTask(text)');
  assert.ok(guard>=0 && guard<send && send<clear);
  assert.match(submit,/Your draft has been kept/);
});

test('typed messages are draft-saved and thread changes persist before model completion',()=>{
  assert.match(app,/function composerDraftKey\(\)/);
  assert.match(app,/function saveComposerDraft\(value\)/);
  assert.match(app,/function restoreComposerDraft\(value\)/);
  assert.match(app,/saveComposerDraft\(input\.value\)/);
  assert.match(app,/new MutationObserver\(scheduleThreadPersistence\)/);
  const send=app.match(/async function sendTask\(text(?:, voicePlan = null)?(?:, resumeCheckpoint = null)?\) \{[\s\S]*?\n\}/)?.[0]||'';
  assert.ok(send.indexOf('persistAgentThread()')<send.indexOf('await runAgentTask'));
});

test('clear confirmation is in-app and explicit',()=>{
  assert.match(html,/id="clear-history-confirmation"/);
  assert.match(html,/id="clear-chats-cancel"/);
  assert.match(html,/id="clear-chats-confirm"/);
  assert.doesNotMatch(sessions,/window\.confirm/);
});

test('clearing chats preserves drafts, activity, checkpoints and settings',()=>{
  const h=harness({
    'fluffy-conversation':'[]','fluffy-conversation:personal':'[1]','fluffy-conversation:project':'[2]',
    'fluffy-draft:personal':'draft','fluffy-draft:project':'draft2','fluffy-archives':'[{}]',
    'fluffy-activity':'[{}]','fluffy-task-checkpoint:personal':'{}','fluffy-screen-task:project':'{}',
    'fluffy-spaces':'[]','fluffy-active-space':'personal','fluffy-settings':'{}'
  });
  h.ctx.initializeSessions();
  h.els.get('history-open').onclick();
  h.els.get('clear-all-chats').onclick();
  assert.equal(h.els.get('clear-history-confirmation').hidden,false);
  h.els.get('clear-chats-cancel').onclick();
  assert.equal(h.els.get('clear-history-confirmation').hidden,true);
  h.els.get('clear-all-chats').onclick();
  h.els.get('clear-chats-confirm').onclick();
  for(const key of ['fluffy-conversation','fluffy-conversation:personal','fluffy-conversation:project','fluffy-archives']) assert.equal(h.map.has(key),false,key);
  for(const key of ['fluffy-draft:personal','fluffy-draft:project','fluffy-activity','fluffy-task-checkpoint:personal',
    'fluffy-screen-task:project','fluffy-spaces','fluffy-active-space','fluffy-settings']) assert.equal(h.map.has(key),true,key);
  assert.equal(h.els.get('agent-thread').children.length,0);
  assert.equal(h.els.get('welcome-panel').classList.contains('hidden'),false);
  assert.equal(h.els.get('agent-input').value,'');
  assert.equal(h.els.get('history-list').hidden,false);
  assert.equal(h.els.get('clear-history-confirmation').hidden,true);
  assert.equal(h.ctx.activityRendered,true);
  h.els.get('history-open').onclick();
  assert.equal(h.els.get('history-list').hidden,false);
  assert.equal(h.els.get('clear-history-confirmation').hidden,true);
});

test('clear operation is blocked while work is active',()=>{
  const h=harness({'fluffy-conversation:personal':'[]'});
  h.ctx.activeAgentRun={taskId:'busy'};
  h.ctx.initializeSessions();
  h.els.get('clear-all-chats').onclick();
  assert.equal(h.els.get('clear-history-confirmation').hidden,true);
  assert.equal(h.map.has('fluffy-conversation:personal'),true);
});
