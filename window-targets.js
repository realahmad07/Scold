'use strict';
// Window titles are hints only. The user selects the target and approves its preview.
function normalizeWindowName(value) {
  return String(value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function suggestWindow(windows, target) {
  const query=normalizeWindowName(target);
  if (!query || query.length<2) return '';
  const words=query.split(' ');
  const matches=(Array.isArray(windows)?windows:[]).filter(item=>{
    const title=normalizeWindowName(item.name);
    return item.id && !String(item.id).startsWith('screen:') && words.every(word=>(' '+title+' ').includes(' '+word+' '));
  });
  return matches.length===1 ? matches[0].id : '';
}
const targets={normalizeWindowName,suggestWindow};
if (typeof module==='object' && module.exports) module.exports=targets;
else globalThis.ScoldWindowTargets=targets;
