'use strict';
// Only fully specified, single edits use this path. Other requests go to the planner.
function selectedOfficePlan(prompt,kind) {
  const text=String(prompt || '').trim().replace(/^(?:please\s+)/i,'');
  const quoted='["“]([^"“”\\r\\n]{1,500})["”]';
  const match=pattern=>text.match(new RegExp('^'+pattern+'[.!]?$','i'));
  let m, change;
  if (kind==='word') {
    m=match('(?:in the selected document,\\s*)?(?:change|replace)\\s+'+quoted+'\\s+(?:to|with)\\s+'+quoted);
    if (m) change={type:'replace_text',find:m[1],replacement:m[2]};
    else {
      m=match('(?:add|append)\\s+'+quoted+'\\s+to the end of (?:this|the selected|the open) document');
      if (m) change={type:'append_text',text:m[1]};
    }
  } else if (kind==='excel') {
    m=match('set\\s+([A-Z]{1,3}[1-9]\\d*)\\s+to\\s+(?:'+quoted+'|(-?\\d+(?:\\.\\d+)?))\\s+in\\s+the\\s+(?:selected\\s+)?workbook\\s+on\\s+the\\s+([\\w -]{1,80})\\s+sheet');
    if (m) change={type:'set_cells',sheet:m[4],cells:[{address:m[1].toUpperCase(),value:m[2]===undefined?Number(m[3]):m[2]}]};
    if (!change) {
      m=text.match(/^create\s+(?:a\s+)?(column|bar|line|pie)\s+chart\s+titled\s+["“]([^"“”\r\n]{1,160})["”]\s+from\s+([A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?)\s+in\s+(?:the\s+)?(?:selected\s+)?workbook\s+on\s+the\s+([\w -]{1,80})\s+sheet[.!]?$/i);
      if (m) change={type:'create_chart',chartType:m[1].toLowerCase(),title:m[2],range:m[3].toUpperCase(),sheet:m[4].trim()};
    }
    if (!change) {
      const range='([A-Z]{1,3}[1-9]\\d{0,6}:[A-Z]{1,3}[1-9]\\d{0,6})';
      m=text.match(new RegExp('^create\\s+(?:a\\s+)?pivot\\s*table\\s+from\\s+([^!\\r\\n]{1,80})!'+range+'\\s+to\\s+([^!\\r\\n]{1,80})!'+range+'\\s+with\\s+rows?=([^,]+),\\s*values?=(.+?)[.!]?$', 'i'));
      if (m) {
        const dataFields=m[6].split(',').map(entry=>{
          const field=entry.trim().match(/^(.+?)\s*:\s*(sum|count|average|min|max)$/i);
          return field?{field:field[1].trim(),function:field[2].toLowerCase()}:null;
        });
        if (m[5].trim() && dataFields.length>=1 && dataFields.length<=4 && dataFields.every(field=>field&&field.field&&field.field.length<=128))
          change={type:'create_pivot_table',sheet:m[1].trim(),range:m[2].toUpperCase(),destinationSheet:m[3].trim(),outputRange:m[4].toUpperCase(),rowField:m[5].trim(),dataFields};
      }
    }
  } else if (kind==='powerpoint') {
    m=match('add a slide titled\\s+'+quoted+'\\s+with the bullet\\s+'+quoted+'\\s+to this presentation');
    if (m) change={type:'append_slide',title:m[1],bullets:[m[2]]};
  }
  if (!change) return null;
  return {route:'tools',reply:'I’ll apply the requested edit to the selected Office file.',
    steps:[{tool:'edit_office_document',args:change}],continue:false};
}
module.exports={selectedOfficePlan};
