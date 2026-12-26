'use strict';
// One opt-in Windows integration scenario using two disposable WinForms windows.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const {spawn,execFile,execFileSync}=require('node:child_process');
const {promisify}=require('node:util'), {once}=require('node:events');
const workflow=require('../desktop-workflow');
const exec=promisify(execFile), root=path.resolve(__dirname,'..');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
if (process.platform!=='win32' || !process.argv.includes('--live')) throw Error('Run on Windows with --live.');
const native=path.join(root,'native','FluffyDesktop.exe');
const compiler=['Framework64','Framework'].map(x=>path.join(process.env.WINDIR || 'C:\\Windows','Microsoft.NET',x,'v4.0.30319','csc.exe')).find(fs.existsSync);
if (!compiler || !fs.existsSync(native)) throw Error('Build the native helper and install the Windows .NET Framework compiler first.');
const work=path.join(root,'work'); fs.mkdirSync(work,{recursive:true});
const dir=fs.mkdtempSync(path.join(work,'multiwindow-smoke-')), children=[];
async function stop(child) {
  if (child.exitCode!==null) return true;
  const closed=once(child,'close').then(()=>true,()=>false);
  child.kill();
  return Promise.race([closed,sleep(3000).then(()=>false)]);
}
async function waitReady(folder,child) {
  const file=path.join(folder,'ready.txt');
  for (let i=0;i<100;i++) {
    if (fs.existsSync(file)) return fs.readFileSync(file,'utf8').trim();
    if (child.exitCode!==null) throw Error('Fixture exited before startup.');
    await sleep(100);
  }
  throw Error('Fixture startup timed out.');
}
async function run() {
  let passed=false;
  try {
    const exe=path.join(dir,'fixture.exe');
    execFileSync(compiler,['/nologo','/target:winexe','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
      '/reference:System.Web.Extensions.dll','/out:'+exe,path.join(root,'benchmarks','windows-fixture.cs')],{windowsHide:true});
    const handles=[];
    for (const name of ['first','second']) {
      const folder=path.join(dir,name); fs.mkdirSync(folder);
      const child=spawn(exe,[folder],{stdio:'ignore',windowsHide:false}); children.push(child);
      handles.push(await waitReady(folder,child));
    }
    class Element {
      constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.value='';}
      append(...items){this.children.push(...items);}
      addEventListener(){}
      setAttribute(name,value){this[name]=value;}
      remove(){}
    }
    const ids=new Map(), document={getElementById:id=>{if(!ids.has(id)) ids.set(id,new Element(id));return ids.get(id);},
      createElement:tag=>new Element(tag),createTextNode:text=>({text})};
    class Option {constructor(text,value){this.text=text;this.value=value;}}
    const bridge={
      listDesktopTargets:async()=>({windows:handles.map((id,i)=>({id,name:'Fixture '+i}))}),
      captureDesktopWindow:async handle=>{
        const {stdout}=await exec(native,['--elements-window',handle,'10000','10000'],{windowsHide:true,timeout:10000,maxBuffer:200000});
        return {captureId:handle,name:'Fixture '+handles.indexOf(handle),image:'',width:10000,height:10000,
          elements:stdout.trim().split(/\r?\n/).filter(Boolean).map(JSON.parse)};
      },
      discardDesktopPreview:()=>{},
      executeDesktopActions:job=>new Promise((resolve,reject)=>{
        if (!handles.includes(job.sourceId)) return reject(Error('Unexpected fixture target.'));
        const child=spawn(native,[],{windowsHide:true,stdio:['pipe','pipe','pipe']});
        let output='', error='';
        const timer=setTimeout(()=>{child.kill();reject(Error('Native fixture action timed out.'));},15000);
        child.stdout.on('data',b=>output+=b); child.stderr.on('data',b=>error+=b);
        child.on('error',e=>{clearTimeout(timer);reject(e);});
        child.on('close',code=>{clearTimeout(timer);code===0 && output.includes('ok') ? resolve() : reject(Error(error || 'Native fixture action failed.'));});
        child.stdin.on('error',()=>{});
        child.stdin.end(JSON.stringify({windowHandle:job.sourceId,width:job.width,height:job.height,
          backgroundControl:true,strictBackground:true,actions:job.actions})+'\n');
      })
    };
    const answer=new Element('answer'), append=answer.append.bind(answer);
    answer.append=(...items)=>{
      append(...items);
      const form=items.find(x=>x.tag==='form');
      if(form) queueMicrotask(()=>{
        const selects=form.children.flatMap(x=>x.children || []).filter(x=>x.tag==='select');
        selects.forEach((s,i)=>s.value=handles[i]); form.onsubmit({preventDefault(){}});
      });
    };
    const context=vm.createContext({document,Option,window:{fluffy:bridge},ScoldDesktopWorkflow:workflow,
      ScoldSkillInputs:require('../skill-inputs'),
      chooseRunAction:async()=>true,queueMicrotask,console,setTimeout});
    vm.runInContext(fs.readFileSync(path.join(root,'desktop-workflow-ui.js'),'utf8'),context);
    const step=(type,name,role,parameter)=>({type,name,role,...(parameter?{parameter}:{})});
    const w=workflow.appendWorkflow({kind:'windows',version:1,windowTitle:'First',steps:[
      step('type','Reference field','Edit','reference'),step('click','Commit record','Button')]},
      {kind:'windows',version:1,windowTitle:'Second',steps:[
        step('type','Description field','Edit','description'),step('click','Commit record','Button'),step('click','Review record','Button')]});
    const review = w.steps.pop();
    w.steps.push({type:'repeat',count:2,steps:[review]});
    w.expected={windowId:'window_2',name:'Confirm record',role:'Button'};
    const verified=await context.runDesktopWorkflow(w,{reference:'Synthetic reference',description:'Synthetic description'},answer,'act',{stopped:false});
    const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name,'results.jsonl'),'utf8').trim().split(/\r?\n/).at(-1));
    const first=read('first'), second=read('second');
    if (!verified || first.reference!=='Synthetic reference' || second.description!=='Synthetic description' ||
        first.activations!==0 || second.activations!==0) throw Error('Independent fixture results did not match.');
    passed=true;
    console.log(JSON.stringify({passed,windows:2,verifiedIndicator:true,repeatedClicks:2,foregroundActivations:0,
      scope:'Two disposable WinForms windows; native helper and workflow replay with simulated selection UI.'},null,2));
  } finally {
    const closed=await Promise.all(children.map(stop));
    if (passed && closed.every(Boolean) && path.dirname(path.resolve(dir))===path.resolve(work))
      fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
    else console.error('Fixture files retained at '+dir);
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
