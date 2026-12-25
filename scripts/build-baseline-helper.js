'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'), dir=path.join(root,'work','baseline-helper');
const ref=process.argv.find(x=>x.startsWith('--ref='))?.slice(6) || '1e5e2cc37cacd04527ed912a62553d7f13ea01c7';
fs.mkdirSync(dir,{recursive:true});
const compiler=['Framework64','Framework'].map(x=>path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET',x,'v4.0.30319','csc.exe')).find(fs.existsSync);
if(!compiler)throw Error('Windows .NET Framework compiler not found.');
const source=execFileSync('git',['show',ref + ':native/FluffyDesktop.cs'],{cwd:root,encoding:'utf8'});
fs.writeFileSync(path.join(dir,'FluffyDesktop.cs'),source);
const framework=path.dirname(compiler),wpf=path.join(framework,'WPF');
execFileSync(compiler,['/nologo','/target:exe','/optimize+','/reference:System.Web.Extensions.dll','/reference:System.Drawing.dll',
  '/reference:'+path.join(wpf,'UIAutomationClient.dll'),'/reference:'+path.join(wpf,'UIAutomationTypes.dll'),
  '/reference:'+path.join(wpf,'WindowsBase.dll'),'/out:'+path.join(dir,'FluffyDesktop.exe'),path.join(dir,'FluffyDesktop.cs')],{windowsHide:true,stdio:'inherit'});
console.log(path.join(dir,'FluffyDesktop.exe'));
