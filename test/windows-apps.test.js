'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const { EventEmitter }=require('node:events');
const { AppCatalog, rankApps, chooseApp, normalizeName, launchCatalogApp }=require('../windows-apps');
const apps=[
  {id:'start:1',name:'Paint',kind:'start',target:'Paint.App'},
  {id:'start:2',name:'Paint 3D',kind:'start',target:'Paint3D.App'},
  {id:'shortcut:3',name:'Visual Studio Code',kind:'shortcut',target:'C:/Code.lnk'}
];
test('application lookup ranks exact names, spelling variants and ambiguous matches',()=>{
  assert.equal(normalizeName('Éditeur.EXE'),'editeur');
  assert.equal(rankApps(apps,'Paint')[0].id,'start:1');
  assert.equal(chooseApp(apps,'Paint').item.id,'start:1');
  assert.equal(chooseApp(apps,'Visual Studio').item.id,'shortcut:3');
  assert.equal(chooseApp(apps,'unrelated').item,undefined);
  const duplicate=[...apps,{id:'start:4',name:'Paint',kind:'start',target:'Other.App'}];
  assert.ok(chooseApp(duplicate,'Paint').error);
  assert.equal(chooseApp(duplicate,'Paint','start:4').item.target,'Other.App');
});
test('catalog shares in-flight discovery, caches results and refreshes on request',async()=>{
  let calls=0;
  const catalog=new AppCatalog({discoverStart:async()=>{calls++;return apps.slice(0,2);},
    discoverShortcuts:async()=>[apps[2]],now:()=>100,ttl:500});
  const [a,b]=await Promise.all([catalog.list(),catalog.list()]);
  assert.equal(a.length,3);assert.equal(b.length,3);assert.equal(calls,1);
  await catalog.search('Paint');assert.equal(calls,1);
  await catalog.list(true);assert.equal(calls,2);
});
test('catalog launches a selected app through its registered target',async()=>{
  let args;
  const result=await launchCatalogApp(apps[0],async()=>'',(...values)=>{
    args=values;const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child;
  });
  assert.equal(result.launchRequested,true);
  assert.equal(args[0],'explorer.exe');assert.deepEqual(args[1],['shell:AppsFolder\\Paint.App']);
  let shortcut;
  await launchCatalogApp(apps[2],async p=>{shortcut=p;return '';});
  assert.equal(shortcut,'C:/Code.lnk');
});
