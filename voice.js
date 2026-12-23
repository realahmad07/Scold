const {app,ipcMain}=require('electron');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
let voiceProcess=null;
function stopWindowsVoice(id){
  if(!voiceProcess||(id&&voiceProcess.id!==id))return;
  const current=voiceProcess;voiceProcess=null;current.child.kill();
  if(!current.owner.isDestroyed())current.owner.send('fluffy:voice:event',{type:'ended',id:current.id});
}
ipcMain.handle('fluffy:voice:start',(event,options)=>{
  stopWindowsVoice();
  const id=String(options?.id||randomUUID());
  const language=String(options?.language||'en-US').slice(0,35);
  const executable=app.isPackaged?path.join(process.resourcesPath,'FluffyVoice.exe'):path.join(__dirname,'native','FluffyVoice.exe');
  const child=spawn(executable,[language],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  const current={id,child,owner:event.sender};voiceProcess=current;
  const send=data=>{if(voiceProcess===current&&!event.sender.isDestroyed())event.sender.send('fluffy:voice:event',{...data,id})};
  let pending='';let reportedError=false;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
    pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop()||'';
    for(const line of lines){try{const data=JSON.parse(line);if(data.type==='error')reportedError=true;send(data)}catch{}}
  });
  child.stderr.resume();
  child.once('error',()=>{reportedError=true;send({type:'error',message:'Windows speech recognition could not start.'})});
  child.once('close',code=>{
    if(voiceProcess!==current)return;
    if(code!==0&&!reportedError)send({type:'error',message:'Windows speech recognition stopped. Check your microphone and installed speech languages.'});
    else if(!reportedError)send({type:'ended'});
    voiceProcess=null;
  });
  return {id};
});
ipcMain.handle('fluffy:voice:stop',(_event,id)=>{stopWindowsVoice(String(id||''));return true});

module.exports={stopWindowsVoice};
