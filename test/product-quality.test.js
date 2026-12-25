'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { actionKey, ledgerEntry, assessPlan, cleanLedger } = require('../decision-policy');
const { percentile, summarizeTasks, usageFromResponse } = require('../quality-metrics');
const { ProviderHealth, isTemporaryFailure } = require('../provider-health');
const { PluginRegistry, defineTool, loadBundledPlugins } = require('../plugin-sdk');
const { AgentState } = require('../agent-state');
const { taskCases, policyCases } = require('../benchmarks/task-cases');
const { validatePlan } = require('../plan-validation');

test('held-out plans and recovery decisions conform to expected outcomes', () => {
  assert.ok(taskCases.length >= 12);
  for (const item of taskCases) {
    const p = validatePlan(JSON.stringify(item.candidate));
    assert.equal(p.route, item.route, item.id);
    if (item.tool) assert.ok(p.steps.some(s => s.tool === item.tool), item.id);
  }
  for (const item of policyCases(actionKey)) {
    assert.equal(assessPlan(item.candidate, item.ledger).accepted, item.accepted, item.id);
  }
});
test('action fingerprints are stable and omit argument values from the ledger', () => {
  const a = { tool: 'write_folder_file', args: { name: 'notes', content: 'private text' } };
  const b = { tool: a.tool, args: { content: 'private text', name: 'notes' } };
  assert.equal(actionKey(a), actionKey(b));
  assert.ok(!JSON.stringify(ledgerEntry(a, 'uncertain')).includes('private text'));
  assert.deepEqual(cleanLedger([null, { key: 'bad', status: 'other' }]), []);
  assert.equal(assessPlan({ steps: [b] }, [ledgerEntry(a, 'uncertain')]).accepted, false);
});
test('task metrics use nearest-rank percentiles and exclude paused work from success rate', () => {
  assert.equal(percentile([1,2,3,4,5],.5),3);
  assert.equal(percentile([1,2,3,4,5],.95),5);
  const s = summarizeTasks([{status:'completed',elapsedMs:10,cost:0.1,retries:1},
    {status:'failed',elapsedMs:30,cost:null}, {status:'paused',elapsedMs:999}]);
  assert.equal(s.successRate,.5); assert.equal(s.p95Ms,30); assert.equal(s.cost,.1); assert.equal(s.retries,1);
  assert.deepEqual(usageFromResponse({usage:{prompt_tokens:12,completion_tokens:4,cost:.2}}),
    {inputTokens:12,outputTokens:4,cost:.2});
  assert.equal(usageFromResponse({}).cost,null);
});
test('provider cooldown recovers and does not classify credential failures as temporary', () => {
  let now = 10;
  const health = new ProviderHealth({now:() => now, threshold:2, cooldownMs:20});
  health.failure('a'); assert.equal(health.available('a'),true);
  health.failure('a'); assert.equal(health.available('a'),false);
  now = 31; assert.equal(health.available('a'),true);
  assert.equal(isTemporaryFailure(new Error('HTTP 429')),true);
  assert.equal(isTemporaryFailure(new Error('HTTP 401')),false);
});
test('bundled plugins validate arguments and execute reusable tools', async () => {
  const plugins = loadBundledPlugins();
  assert.ok(plugins.list().some(x => x.name === 'text.statistics'));
  assert.deepEqual(await plugins.run('text.statistics',{text:'one two\nthree'}),
    {characters:13,words:3,lines:2});
  assert.deepEqual(await plugins.run('text.sort_lines',{text:'b\na\nb',unique:true}),{text:'a\nb'});
  await assert.rejects(plugins.run('text.statistics',{text:42}), /Invalid plugin argument/);
  await assert.rejects(plugins.run('text.statistics',{text:'x',extra:true}), /Unknown plugin argument/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(plugins.run('text.statistics',{text:'x'},controller.signal), /cancelled/);
  const tool = defineTool({name:'demo.tool',description:'Demo',input:{},run:() => 1});
  assert.throws(() => new PluginRegistry([tool,tool]), /Duplicate/);
});
test('model fallback skips a repeatedly unavailable provider and reports actual calls and cost', async () => {
  const client = require('../model-client'), old = global.fetch, metrics = [];
  let primary = 0, secondary = 0;
  client.setFallbackKeyProvider(async () => 'fixture');
  client.setModelObserver(m => metrics.push(m));
  global.fetch = async url => {
    if (String(url).includes('groq.com')) {
      primary++;
      return {ok:false,status:429,json:async () => ({error:{message:'Rate limit'}})};
    }
    secondary++;
    return {ok:true,json:async () => ({output_text:'ok',usage:{input_tokens:3,output_tokens:2,cost:.01}})};
  };
  try {
    const settings = {provider:'groq',fallbackProvider:'openai',model:'test-fallback-primary'};
    for (let i=0;i<3;i++) assert.equal(await client.requestModel(settings,'fixture','Answer',
      [{role:'user',content:'Hello'}],null,null,{taskId:'task-1'}),'ok');
    assert.equal(primary,2); assert.equal(secondary,3);
    assert.equal(metrics[2].calls,1); assert.equal(metrics[0].calls,2);
    assert.equal(metrics[0].provider,'openai'); assert.equal(metrics[0].cost,.01);
    assert.equal(metrics[0].taskId,'task-1');
  } finally { global.fetch = old; client.setModelObserver(null); client.setFallbackKeyProvider(null); }
});
test('measurements are buffered and persisted with checkpoints', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'scold-quality-'));
  try {
    const file = path.join(dir,'state.json'), state = new AgentState(file);
    state.recordMetric({taskId:'task',ms:12,success:true});
    assert.equal(fs.existsSync(file),false);
    state.put('jobs',{id:'task',state:'planning',ledger:[ledgerEntry({tool:'browser_search',args:{query:'x'}},'completed')]});
    state.flushMetrics();
    const reopened = new AgentState(file);
    assert.equal(reopened.data.metrics.length,1);
    assert.equal(reopened.data.jobs[0].ledger[0].status,'completed');
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
test('planner repairs a duplicate action before returning a plan', async () => {
  const handlers = new Map(), file = path.resolve(__dirname,'..','planner.js');
  const mod = new Module(file,module); mod.filename=file; mod.paths=Module._nodeModulePaths(path.dirname(file));
  const originalRequire=mod.require.bind(mod);
  mod.require = name => name === 'electron' ? {ipcMain:{on:()=>{},handle:(id,fn)=>handlers.set(id,fn)}} : originalRequire(name);
  mod._compile(fs.readFileSync(file,'utf8'),file);
  mod.exports.registerPlanner({readSettings:()=>({provider:'groq',model:'fixture'}),modelKey:async()=> 'fixture'});
  const old=global.fetch; let calls=0;
  global.fetch=async () => {
    calls++;
    const plan = calls === 1 ? {route:'tools',reply:'Write',steps:[{tool:'write_folder_file',args:{name:'a',content:'b'}},
      {tool:'write_folder_file',args:{name:'a',content:'b'}}]} : {route:'chat',reply:'The action already ran.',steps:[]};
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(plan)}}]})};
  };
  try {
    const result=await handlers.get('fluffy:agent:plan')({sender:{id:1}},{taskId:'repair',prompt:'Prepare my notes'});
    assert.equal(validatePlan(result.output).route,'chat'); assert.equal(calls,2);
  } finally {global.fetch=old;}
});
