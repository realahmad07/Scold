const root=document.querySelector('#companion');
const label=document.querySelector('#status');
document.querySelector('#open').addEventListener('click',()=>window.fluffy.openFromMascot());
document.querySelector('#hide').addEventListener('click',()=>window.fluffy.hideMascot());
window.fluffy.onMascotState(({mood,label:nextLabel}={})=>{
  const allowed=['idle','thinking','working','analyzing','planning','happy','sad','listening'];
  root.className='mood-'+(allowed.includes(mood)?mood:'idle');
  label.textContent=String(nextLabel||'Here when you need me').slice(0,60);
});
