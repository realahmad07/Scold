(function(root,factory){
  const api=factory();
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.ScoldDesktopWait=api;
})(globalThis,function(){
  'use strict';
  function desktopWaitDelay(attempt) { return [1000,2000,4000][attempt] || 0; }
  async function waitForDesktopRefresh(task, delay, sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))) {
    let remaining=delay;
    while (remaining>0 && !task.stopped && !task.paused && !task.pendingDirections?.length) {
      const slice=Math.min(100,remaining);
      await sleep(slice); remaining-=slice;
    }
    return !task.stopped && !task.paused && !task.pendingDirections?.length;
  }
  return {desktopWaitDelay,waitForDesktopRefresh};
});
