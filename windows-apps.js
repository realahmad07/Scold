'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
function normalizeName(value) {
  return String(value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/\.(lnk|exe|url)$/i,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim().slice(0,120);
}
function appId(kind, target) {
  return kind + ':' + createHash('sha256').update(String(target).toLowerCase()).digest('hex').slice(0,24);
}
function distance(a,b) {
  let row = Array.from({length:b.length+1},(_,i)=>i);
  for (let i=1;i<=a.length;i++) {
    const next=[i];
    for (let j=1;j<=b.length;j++) next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    row=next;
  }
  return row[b.length];
}
function scoreName(query, name) {
  const a=normalizeName(query), b=normalizeName(name);
  if (!a || !b) return 0;
  if (a===b) return 1;
  if (b.startsWith(a+' ')) return .88;
  const aa=a.split(' '), bb=b.split(' ');
  const overlap=aa.filter(w=>bb.includes(w)).length;
  if (overlap===aa.length) return .82;
  if (Math.max(a.length,b.length)<=60) {
    const similarity=1-distance(a,b)/Math.max(a.length,b.length);
    if (similarity>=.75) return Math.min(.79,similarity*.9);
  }
  return overlap ? .55*overlap/aa.length : 0;
}
function rankApps(entries, query, limit=12) {
  const q=normalizeName(query);
  return entries.map(item=>({...item,score:q?scoreName(q,item.name):0}))
    .filter(item=>!q || item.score>=.5)
    .sort((a,b)=>b.score-a.score || a.name.localeCompare(b.name))
    .slice(0,Math.max(1,Math.min(30,limit)));
}
function chooseApp(entries, query, id) {
  if (id) {
    const item=entries.find(x=>x.id===id);
    return item ? {item} : {error:'That application is no longer in the catalog.'};
  }
  const ranked=rankApps(entries,query,3);
  if (!ranked.length || ranked[0].score<.75) return {error:'No confident application match.',candidates:ranked};
  if (ranked[1] && ranked[0].score-ranked[1].score<.11)
    return {error:'Several applications match. Choose the intended one.',candidates:ranked};
  return {item:ranked[0]};
}
function publicApp(item) { return {id:item.id,name:item.name,source:item.kind,score:item.score}; }
async function startApps() {
  const execFileAsync = promisify(execFile);
  // A fixed Windows query returns names and application IDs for the current user.
  const script='[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress';
  const {stdout}=await execFileAsync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,timeout:10000,maxBuffer:4*1024*1024,encoding:'utf8'});
  const parsed=JSON.parse(stdout.replace(/^\uFEFF/,'').trim() || '[]');
  return (Array.isArray(parsed)?parsed:[parsed]).filter(x=>x?.Name && x?.AppID)
    .map(x=>({id:appId('start',x.AppID),name:String(x.Name),kind:'start',target:String(x.AppID)}));
}
async function shortcuts(env=process.env) {
  const roots=[env.APPDATA,env.ProgramData || env.PROGRAMDATA].filter(Boolean)
    .map(root=>path.join(root,'Microsoft','Windows','Start Menu','Programs'));
  const queue=roots.map(folder=>({folder,depth:0})), found=[];
  while (queue.length && found.length<1500) {
    const {folder,depth}=queue.shift();
    let entries; try { entries=await fs.readdir(folder,{withFileTypes:true}); } catch {continue;}
    for (const entry of entries) {
      const target=path.join(folder,entry.name);
      if (entry.isDirectory() && depth<5) queue.push({folder:target,depth:depth+1});
      else if (entry.isFile() && /\.lnk$/i.test(entry.name)) found.push({
        id:appId('shortcut',target),name:entry.name.replace(/\.lnk$/i,''),kind:'shortcut',target
      });
      if (found.length>=1500) break;
    }
  }
  return found;
}
class AppCatalog {
  constructor({discoverStart=startApps,discoverShortcuts=shortcuts,now=Date.now,ttl=300000}={}) {
    Object.assign(this,{discoverStart,discoverShortcuts,now,ttl}); this.entries=null; this.pending=null; this.expires=0;
  }
  async list(refresh=false) {
    if (!refresh && this.entries && this.now()<this.expires) return this.entries;
    if (this.pending) return this.pending;
    this.pending=(async()=>{
      const results=await Promise.allSettled([this.discoverStart(),this.discoverShortcuts()]);
      const all=results.flatMap(r=>r.status==='fulfilled'?r.value:[]);
      const byId=new Map(), startNames=new Set(all.filter(x=>x.kind==='start').map(x=>normalizeName(x.name)));
      for (const item of all) if (item?.id && normalizeName(item.name) && !(item.kind==='shortcut' && startNames.has(normalizeName(item.name))))
        byId.set(item.id,item);
      if (!byId.size && results.every(r=>r.status==='rejected')) throw new Error('Windows application discovery is unavailable.');
      this.entries=[...byId.values()]; this.expires=this.now()+this.ttl; return this.entries;
    })();
    try {return await this.pending;} finally {this.pending=null;}
  }
  async search(query='',refresh=false) {return rankApps(await this.list(refresh),query).map(publicApp);}
  async resolve(query,id='') {return chooseApp(await this.list(),query,id);}
}
async function launchCatalogApp(item, openPath, spawnProcess=spawn) {
  if (item.kind==='shortcut') {
    const error=await openPath(item.target); if (error) throw new Error(error);
  } else if (item.kind==='start') {
    await new Promise((resolve,reject)=>{
      const child=spawnProcess('explorer.exe',['shell:AppsFolder\\'+item.target],{detached:true,windowsHide:true,stdio:'ignore'});
      child.once('error',reject); child.once('spawn',()=>{child.unref();resolve();});
    });
  } else throw new Error('Unknown application type.');
  return {opened:item.name,appId:item.id,launchRequested:true};
}
module.exports={normalizeName,scoreName,rankApps,chooseApp,publicApp,AppCatalog,launchCatalogApp,appId};
