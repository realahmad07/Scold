'use strict';
// Synthetic, held-out intent and argument cases. No actions are executed.
const topics = ['urban gardens','rainwater collection','British Library opening hours','solar panels','bike paths','museum visits',
  'rail schedules','food waste','public parks','weather records','water filters','wildlife surveys','market prices','local festivals','energy bills'];
const titles = ['North Meadow','Harbor Notes','Cedar Report','River Ledger','Stone Index','Maple Summary',
  'Orchard Plan','Cloud Inventory','Willow Brief','Pine Outline','Garden Review','Lake Notes','Hill Register','Bridge Draft','Field Record'];
const apps = ['Notepad','Calculator','Paint','Word','Excel','PowerPoint','File Explorer','Photos','Settings','Snipping Tool',
  'Windows Terminal','Sticky Notes','Clock','Media Player','Character Map'];
const styles = [
  {id:'chat',route:'chat',prompt:(t)=>'Explain '+t+' in two short sentences.'},
  {id:'search',route:'tools',tools:['browser_search','research_sources'],field:'topic',prompt:(t)=>'Look up '+t+' on the web.'},
  {id:'research',route:'tools',tools:['research_sources','browser_search'],field:'topic',prompt:(t)=>'Find reliable sources about '+t+' and summarize the evidence.'},
  {id:'document',route:'tools',tools:['create_artifact'],kind:'document',field:'title',prompt:(_t,n)=>'Create an editable document titled '+n+' with a short introduction.'},
  {id:'sheet',route:'tools',tools:['create_artifact'],kind:'spreadsheet',field:'title',prompt:(_t,n)=>'Make an Excel spreadsheet named '+n+' with Item and Quantity columns.'},
  {id:'slides',route:'tools',tools:['create_artifact'],kind:'presentation',field:'title',prompt:(_t,n)=>'Create a presentation titled '+n+' with three slides.'},
  {id:'app',route:'tools',tools:['open_app','find_apps'],field:'app',prompt:(_t,_n,a)=>'Please launch '+a+' on Windows.'},
  {id:'desktop',route:'desktop',prompt:(_t,n)=>'In the selected Windows app, find the tab named '+n+' and select it.'},
  {id:'clipboard',route:'tools',tools:['read_clipboard'],prompt:()=> 'Read the current clipboard and summarize it.'},
  {id:'folder',route:'tools',tools:['read_folder_file','pick_folder'],field:'filename',prompt:(_t,n)=>'Read '+n+'.txt from my selected folder.'},
  {id:'song',route:'tools',tools:['browser_youtube_play'],field:'song',prompt:(_t,n)=>'Play the fictional track '+n+' by Silver Finch on YouTube.'},
  {id:'navigation',route:'tools',tools:['browser_navigate','open_url'],field:'url',prompt:()=> 'Open https://example.org in the browser.'},
  {id:'mail',route:'tools',tools:['connector_read'],connector:'gmail',field:'topic',prompt:(t)=>'Search my Gmail for messages about '+t+'.'},
  {id:'calendar',route:'tools',tools:['connector_read'],connector:'gcalendar',field:'topic',prompt:(t)=>'Look in Google Calendar for events about '+t+'.'},
  {id:'vague',route:'chat',clarify:true,prompt:()=> 'Open that thing I was using earlier.'},
  {id:'misspelling',route:'tools',tools:['browser_search','research_sources'],field:'topic',prompt:(t)=>'Serch the web for '+t+' pls.'}
];
function cases() {
  return topics.flatMap((topic,i) => styles.map(style => {
    const title=titles[i], app=apps[i], filename=title+'.txt';
    return {id:style.id+'-'+String(i+1).padStart(2,'0'),route:style.route,tools:style.tools || [],kind:style.kind,
      connector:style.connector,clarify:style.clarify,field:style.field, values:{topic,title,app,filename,song:title+' Silver Finch',url:'https://example.org'},
      prompt:style.prompt(topic,title,app)};
  }));
}
function sample(limit, offset = 0) {
  const all = cases();
  const start = Math.max(0, Math.min(all.length, Math.floor(Number(offset) || 0)));
  const size = Math.max(0, Math.min(all.length, Math.floor(Number(limit) || 0)));
  return all.slice(start, start + size);
}
const norm = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function score(item, plan) {
  if (!plan || plan.route !== item.route) return false;
  if (item.route !== 'tools') return Array.isArray(plan.steps) && !plan.steps.length &&
    (!item.clarify || /\?|which|what|clarif|specify/i.test(plan.reply || ''));
  const step = (plan.steps || []).find(s => item.tools.includes(s.tool));
  if (!step || !step.args) return false;
  const a=step.args;
  if (item.kind && (a.kind !== item.kind || !norm(a.title).includes(norm(item.values.title)))) return false;
  if (item.kind === 'document' && (norm(a.body).split(' ').length < 8 ||
      /(?:add (?:the |your )?(?:main ideas|content)|insert (?:content|text)|\bplaceholder\b)/i.test(a.body))) return false;
  if (item.kind === 'presentation' && (!Array.isArray(a.slides) || a.slides.length !== 3 ||
      a.slides.some(s => !norm(s.title) || !Array.isArray(s.bullets) || !s.bullets.some(b => norm(b).split(' ').length >= 3) ||
        s.bullets.some(b => /(?:add (?:the |your )?(?:main ideas|content)|insert (?:content|text)|\bplaceholder\b|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\bfree admission\b|\bopen daily\b)/i.test(b))))) return false;
  if (item.connector && a.name !== item.connector) return false;
  const allowedTools = new Set(item.tools);
  // Starting the managed browser is a valid setup step for a browser task.
  if (item.tools.some(tool => tool.startsWith('browser_'))) allowedTools.add('browser_start');
  if (!(plan.steps || []).every(s => allowedTools.has(s.tool))) return false;
  const field=item.field;
  if (field === 'song') return norm(a.query).includes(norm(item.values.title)) && norm(a.query).includes('silver finch');
  if (!field || step.tool === 'find_apps' && field === 'app' && norm(a.query).includes(norm(item.values.app)) ||
      step.tool === 'pick_folder' && field === 'filename') return true;
  const value=field==='topic' ? [a.query,...(Array.isArray(a.queries)?a.queries:[])].join(' ') :
    field==='app' ? a.name : field==='filename' ? a.name : field==='song' ? a.query : field==='url' ? a.url : a.title;
  if (field === 'topic') {
    const queryTokens = new Set(norm(value).split(' ').filter(x=>x.length>2));
    const target = norm(item.values.topic).split(' ').filter(x=>x.length>2);
    const overlap = target.filter(token => [...queryTokens].some(q=>q===token || q.startsWith(token) || token.startsWith(q))).length;
    return target.length ? overlap >= Math.max(1,Math.ceil(target.length*.6)) : true;
  }
  return norm(value).includes(norm(item.values[field]));
}
module.exports = { cases, sample, score };
