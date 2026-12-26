'use strict';
// Runs the real planner outside the app. Only the plan is produced; no action runs.
const fs=require('node:fs'), path=require('node:path'), Module=require('node:module');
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
module.exports={planner,configuration};
