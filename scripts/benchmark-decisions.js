'use strict';
// Live evaluation is opt-in and sends only synthetic prompts. No planned action is executed.
const fs=require('node:fs'), path=require('node:path'), Module=require('node:module');
const {performance}=require('node:perf_hooks');
const {sample,score,cases}=require('../benchmarks/decision-cases');
const {validatePlan}=require('../plan-validation');
const {assessPlan}=require('../decision-policy');
const {percentile}=require('../quality-metrics');
const {setModelObserver}=require('../model-client');
const root=path.resolve(__dirname,'..'), args=process.argv.slice(2);
const opt=(name,fallback)=>args.find(a=>a.startsWith('--'+name+'='))?.slice(name.length+3) || fallback;
function planner(settings,key) {
  const handlers=new Map(), file=path.join(root,'planner.js'), mod=new Module(file,module);
  mod.filename=file; mod.paths=Module._nodeModulePaths(root);
  const original=mod.require.bind(mod);
  mod.require=name=>name==='electron'?{ipcMain:{on:()=>{},handle:(id,fn)=>handlers.set(id,fn)}}:original(name);
  mod._compile(fs.readFileSync(file,'utf8'),file);
  mod.exports.registerPlanner({readSettings:()=>settings,modelKey:async()=>key,getConnectorNames:()=>['gmail','gcalendar','gdrive']});
  return handlers.get('fluffy:agent:plan');
}
async function configuration() {
  if (args.includes('--saved')) {
    if (!process.versions.electron || process.type !== 'browser') throw Error('--saved requires the Electron executable.');
    const {app,safeStorage}=require('electron');
    app.setName('fluffy-scold'); app.setPath('userData',path.join(app.getPath('appData'),'fluffy-scold'));
    await app.whenReady();
    const {presets}=require('../model-client'), {ProviderKeys}=require('../provider-keys');
    const settings=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'settings.json'),'utf8'));
    const key=await new ProviderKeys(app.getPath('userData'),safeStorage,presets).read(settings.provider);
    return {settings:{...settings,fallbackProvider:''},key};
  }
  const provider=opt('provider',process.env.SCOLD_BENCH_PROVIDER || 'groq');
  const key=process.env.SCOLD_BENCH_KEY || '';
  if (!key && provider !== 'local') throw Error('Set SCOLD_BENCH_KEY privately or use --saved with Electron.');
  return {settings:{provider,model:opt('model',process.env.SCOLD_BENCH_MODEL),apiBase:process.env.SCOLD_BENCH_BASE,fallbackProvider:''},key};
}
async function run() {
  if (!args.includes('--live')) {
    console.log(JSON.stringify({scope:'Corpus inventory only',cases:cases().length},null,2)); return;
  }
  const limit=Math.min(240,Math.max(1,Number(opt('limit','16')) || 16));
  const selected=opt('case','');
  const offset=selected?0:Math.min(cases().length,Math.max(0,Number(opt('offset','0')) || 0));
  const tasks=selected?cases().filter(item=>item.id===selected):sample(limit,offset);
  if (selected && !tasks.length) throw Error('Unknown case ID.');
  const pace=Math.min(60000,Math.max(0,Number(opt('pace','1500')) || 0));
  const {settings,key}=await configuration(), plan=planner(settings,key), metrics=[], rows=[];
  setModelObserver(m=>metrics.push(m));
  try {
    for (const item of tasks) {
      const start=performance.now(), before=metrics.length;
      let correct=false, error=null, actualPlan=null, failureCode=null;
      try {
        const result=await plan({sender:{id:1}},{taskId:item.id,prompt:item.prompt,workMethod:'tools',taskMode:'act',
          ...(item.route==='desktop'?{selectedDesktopTarget:'BenchmarkApp'}:{})});
        const p=validatePlan(result.output); actualPlan=p;
        correct=assessPlan(p,[]).accepted && score(item,p);
      } catch(e) {
        failureCode=String(e.code || e.name || 'Error').slice(0,80);
        const message=String(e.message || '');
        error=e.code==='MODEL_PLAN_INVALID'?'invalid-plan':/429|quota|capacity|503/i.test(message)?'provider-busy'
          :/timeout|respond within|cancel/i.test(message)?'timeout':'request-or-plan-failed';
      }
      const calls=metrics.slice(before);
      rows.push({id:item.id,correct,error,failureCode,plan:actualPlan,ms:Math.round(performance.now()-start),
        calls:calls.reduce((n,m)=>n+(m.calls || 1),0),retries:calls.reduce((n,m)=>n+(m.retries || 0),0),
        requestRounds:calls.length,requestDetails:calls.map(m=>({provider:m.provider,ms:m.ms,success:m.success,calls:m.calls,
          inputTokens:m.inputTokens || 0,outputTokens:m.outputTokens || 0,httpStatuses:m.httpStatuses || [],
          retryWaitMs:m.retryWaitMs || [],transportErrors:m.transportErrors || []})),
        cost:calls.some(m=>m.cost!=null)?calls.reduce((n,m)=>n+(m.cost || 0),0):null});
      console.log(item.id,error || (correct?'correct':'incorrect'));
      if (error==='provider-busy' || error==='timeout') break;
      if (pace) await new Promise(r=>setTimeout(r,pace));
    }
  } finally { setModelObserver(null); }
  const report={scope:'Live planning and argument selection only; no actions executed',provider:settings.provider,
    model:settings.model || null,requested:selected?1:limit,selectedCase:selected || null,offset:selected?null:offset,executed:rows.length,correct:rows.filter(r=>r.correct).length,
    failures:rows.filter(r=>r.error).length,medianMs:percentile(rows.map(r=>r.ms),.5),p95Ms:percentile(rows.map(r=>r.ms),.95),
    calls:rows.reduce((n,r)=>n+r.calls,0),requestRounds:rows.reduce((n,r)=>n+r.requestRounds,0),
    retries:rows.reduce((n,r)=>n+r.retries,0),rows};
  const dir=path.join(root,'work');fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'decision-benchmark-'+Date.now()+'.json');fs.writeFileSync(file,JSON.stringify(report,null,2));
  console.log(JSON.stringify({...report,rows:undefined,file},null,2));
}
run().then(()=>{if(process.versions.electron)require('electron').app.exit(0);}).catch(e=>{
  console.error(String(e.message || 'Benchmark failed.').slice(0,180));process.exitCode=1;
  if(process.versions.electron)require('electron').app.exit(1);
});
