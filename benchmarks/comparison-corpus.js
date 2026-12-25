'use strict';
const JSZip = require('jszip');
const { percentile } = require('../quality-metrics');
const topics = ['delivery','inventory','travel','training','budget','meeting','equipment','research','service','reading'];

function makeCases(count) {
  if (!Number.isInteger(count) || count < 1 || count > 80) throw Error('Choose 1–80 cases per application.');
  const cases = [];
  for (let i = 1; i <= count; i++) {
    const number = String(i).padStart(3,'0'), topic = topics[(i-1) % topics.length];
    for (const kind of ['word','excel','powerpoint']) {
      const id = kind + '-' + number, ext = {word:'docx',excel:'xlsx',powerpoint:'pptx'}[kind];
      const alternate = i % 2 === 0;
      const expected = kind === 'word' ? (alternate ? 'Follow-up: Ready ' : 'Status: Ready ') + number
        : kind === 'excel' ? (alternate ? String(i * 3) : 'Ready ' + number) : 'Review ' + number;
      const cell = alternate ? 'C2' : 'B2';
      const bullet = 'Ready for review ' + number;
      const prompt = kind === 'word' ? `Open the input document. ${alternate ? 'Append' : 'Replace "Status: Pending" with'} "${expected}". Save the edited document to the provided output path.`
        : kind === 'excel' ? `Open the input workbook. Set cell ${cell} to ${alternate ? expected : '"' + expected + '"'}. Save the edited workbook to the provided output path.`
        : `Open the input presentation. Append a slide titled "${expected}" with the bullet "${bullet}". Save to the provided output path.`;
      const artifact = kind === 'word' ? {kind:'document',title:`${topic} ${number}`,body:'Status: Pending'}
        : kind === 'excel' ? {kind:'spreadsheet',title:`${topic} ${number}`,rows:[['Record','Status','Units'],[`${topic} ${number}`,'Pending',0]]}
        : {kind:'presentation',title:`${topic} ${number}`,slides:[{title:`${topic} ${number}`,bullets:['Source record']}]};
      cases.push({id,kind,ext,expected,seedText:`${topic} ${number}`,...(kind === 'word' ? {operation:alternate ? 'append' : 'replace'} : {}),
        ...(kind === 'excel' ? {cell} : {}), ...(kind === 'powerpoint' ? {bullet} : {}),prompt,artifact});
    }
  }
  return cases;
}
function decodeXml(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, code) => {
    if (code[0] === '#') return String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2),16) : Number(code.slice(1)));
    return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[code.toLowerCase()];
  });
}
function textNodes(xml, tag) {
  const pattern = new RegExp('<(?:[\\w-]+:)?' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?' + tag + '>', 'g');
  return [...xml.matchAll(pattern)].map(m => decodeXml(m[1])).join('');
}
async function verifyOutput(item, bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const read = async name => { const file = zip.file(name); return file ? file.async('string') : ''; };
  if (item.kind === 'word') {
    const text = textNodes(await read('word/document.xml'),'t');
    return text.includes(item.seedText) && text.includes(item.expected) &&
      (item.operation === 'append' ? text.includes('Status: Pending') : !text.includes('Status: Pending'));
  }
  if (item.kind === 'excel') {
    const sheet = await read('xl/worksheets/sheet1.xml');
    if (!['B2','C2'].includes(item.cell)) return false;
    const cells = [...sheet.matchAll(/<(?:[\w-]+:)?c\b([^>]*\br=["']([ABC]2)["'][^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?c>/g)];
    async function cellText(address) {
      const cell = cells.find(match => match[2] === address);
      if (!cell) return '';
      if (/\bt=["']s["']/.test(cell[1])) {
        const index = Number(textNodes(cell[3],'v')), strings = await read('xl/sharedStrings.xml');
        const items = [...strings.matchAll(/<(?:[\w-]+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?si>/g)];
        return Number.isInteger(index) && items[index] ? textNodes(items[index][1],'t') : '';
      }
      return textNodes(cell[3],'t') || textNodes(cell[3],'v');
    }
    return await cellText('A2') === item.seedText && await cellText(item.cell) === item.expected;
  }
  const slide = textNodes(await read('ppt/slides/slide2.xml'),'t');
  const original = textNodes(await read('ppt/slides/slide1.xml'),'t');
  return original.includes(item.seedText) && original.includes('Source record') && slide.includes(item.expected) && slide.includes(item.bullet);
}
function summarizeComparison(rows) {
  const verified = rows.filter(r => r.verified && r.status === 'completed');
  return { cases:rows.length, completed:rows.filter(r => r.status === 'completed').length, verified:verified.length,
    firstActionMedianMs:percentile(verified.map(r => r.firstActionMs),.5),
    firstActionP95Ms:percentile(verified.map(r => r.firstActionMs),.95),
    taskMedianMs:percentile(verified.map(r => r.elapsedMs),.5), taskP95Ms:percentile(verified.map(r => r.elapsedMs),.95),
    interventions:rows.reduce((n,r) => n + (Number.isFinite(r.interventions) ? r.interventions : 0),0) };
}
module.exports = { makeCases, verifyOutput, summarizeComparison };
