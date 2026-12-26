'use strict';
const $ = id => document.getElementById(id);
const examples = [
  ['Browser','Research briefing','Research a topic and create a short briefing.','Find official sources and summarize the findings.'],
  ['Documents','Project report','Create an editable Word report with action items.','Summary, findings and next steps'],
  ['Calendar','Team schedule','Find upcoming events on my connected calendar.','Review events and summarize the week.'],
  ['Windows','App workspace','Open the selected app and find the requested item.','Inspect the selected window and verify the result.']
];
const uses = [
  ['Research','Gather sources and prepare a briefing.','Research the latest changes to renewable energy and cite official sources.'],
  ['Browser','Search and navigate using the managed browser.','Find the official Python documentation for asyncio.'],
  ['Office','Create or edit supported Office files.','Create a spreadsheet named Inventory with Item and Quantity columns.'],
  ['Connectors','Work with services after connecting an account.','Summarize my upcoming calendar events.'],
  ['Desktop','Work in a selected Windows app or display.','Find the settings button in the window I select.'],
  ['Voice','Start a spoken conversation and redirect a task.','Start voice conversation, then ask Scold to summarize a document.']
];
let index = 0, timer = null;
function showExample() {
  clearInterval(timer); timer = null;
  const [app,title,prompt,result] = examples[index];
  $('demo-app').textContent = app; $('demo-title').textContent = title;
  $('demo-prompt').textContent = prompt; $('demo-result').textContent = result;
  $('demo-status').textContent = 'Ready'; $('demo-steps').textContent = '';
  $('play-demo').textContent = '▶ Run example';
}
$('play-demo').onclick = () => {
  if (timer) { showExample(); return; }
  let step = 0;
  const phases = [['Thinking','Request understood'],['Working','Using available tools'],['Done','Result checked']];
  $('play-demo').textContent = '↺ Restart';
  const tick = () => {
    const [status,label] = phases[step++];
    $('demo-status').textContent = status;
    const row = document.createElement('div'); row.textContent = '✓ ' + label; $('demo-steps').append(row);
    if (step === phases.length) { clearInterval(timer); timer = null; $('play-demo').textContent = '▶ Run again'; }
  };
  $('demo-steps').textContent = ''; timer = setInterval(tick, 950); tick();
};
$('next-demo').onclick = () => { index = (index + 1) % examples.length; showExample(); };
function selectUse(i) {
  [...$('use-tabs').children].forEach((tab,n) => { tab.setAttribute('aria-selected', String(n === i)); tab.tabIndex = n === i ? 0 : -1; });
  const panel = $('use-panel'); panel.replaceChildren();
  panel.setAttribute('aria-labelledby', 'use-tab-' + i);
  for (const [tag,value] of [['h3',uses[i][0]],['p',uses[i][1]],['blockquote',uses[i][2]]]) {
    const node = document.createElement(tag); node.textContent = value; panel.append(node);
  }
}
uses.forEach(([name],i) => {
  const tab = document.createElement('button'); tab.type = 'button'; tab.id = 'use-tab-' + i;
  tab.setAttribute('role','tab'); tab.textContent = name; tab.setAttribute('aria-controls','use-panel');
  tab.onclick = () => selectUse(i);
  tab.onkeydown = event => {
    if (!['ArrowRight','ArrowLeft','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? uses.length - 1 :
      (i + (event.key === 'ArrowRight' ? 1 : -1) + uses.length) % uses.length;
    selectUse(next); $('use-tab-' + next).focus();
  };
  $('use-tabs').append(tab);
});
selectUse(0); showExample();
const menu = document.querySelector('.menu');
menu.onclick = () => { const open = $('nav').classList.toggle('open'); menu.setAttribute('aria-expanded',String(open)); };
$('nav').addEventListener('click', event => {
  if (event.target.closest('a')) { $('nav').classList.remove('open'); menu.setAttribute('aria-expanded','false'); }
});
$('copy-code').onclick = async () => {
  const button = $('copy-code');
  try { await navigator.clipboard.writeText($('install-code').textContent); button.textContent = 'Copied'; }
  catch { button.textContent = 'Select code to copy'; const range = document.createRange(); range.selectNodeContents($('install-code')); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); }
  setTimeout(() => { button.textContent = 'Copy'; }, 2200);
};
