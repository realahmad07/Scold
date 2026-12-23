const root=document.querySelector('#companion');
const label=document.querySelector('#status');
const artwork=document.querySelector('#companion-image');
const still=document.querySelector('#companion-still');
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
const defaultArtwork='assets/fluffy-cloud.gif';
let appearance={motion:true,label:true,image:null};
function updateMotion(){
  const animate=appearance.motion && !reducedMotion.matches;
  root.dataset.motion=animate?'on':'off';
  if(!animate && artwork.complete && artwork.naturalWidth && artwork.naturalHeight){
    const scale=Math.min(1,768/Math.max(artwork.naturalWidth,artwork.naturalHeight));
    still.width=Math.max(1,Math.round(artwork.naturalWidth*scale));
    still.height=Math.max(1,Math.round(artwork.naturalHeight*scale));
    still.getContext('2d').drawImage(artwork,0,0,still.width,still.height);
    still.hidden=false; artwork.hidden=true;
  } else {
    still.hidden=true; artwork.hidden=false;
  }
}
function applyAppearance(value){
  appearance=value || appearance;
  label.hidden=appearance.label===false;
  root.dataset.label=appearance.label===false?'off':'on';
  const source=appearance.image || defaultArtwork;
  if(artwork.getAttribute('src')!==source) artwork.src=source;
  updateMotion();
}
artwork.addEventListener('load',updateMotion);
artwork.addEventListener('error',()=>{
  if(artwork.getAttribute('src')!==defaultArtwork) artwork.src=defaultArtwork;
});
reducedMotion.addEventListener('change',updateMotion);
window.fluffy.onCompanionAppearance(applyAppearance);
window.fluffy.getCompanionAppearance().then(applyAppearance).catch(()=>{});
document.querySelector('#open').addEventListener('click',()=>window.fluffy.openFromMascot());
document.querySelector('#hide').addEventListener('click',()=>window.fluffy.hideMascot());
window.fluffy.onMascotState(({mood,label:nextLabel}={})=>{
  const allowed=['idle','thinking','working','analyzing','planning','researching','reading','writing','waiting','paused','happy','sad','listening'];
  root.className='mood-'+(allowed.includes(mood)?mood:'idle');
  label.textContent=String(nextLabel||'Here when you need me').slice(0,60);
});
