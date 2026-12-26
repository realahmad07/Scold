const fs = require('node:fs');
const { ipcMain, dialog, BrowserWindow } = require('electron');
const { Document, Paragraph, HeadingLevel, Packer } = require('docx');
const PptxGenJS = require('pptxgenjs');
const ExcelJS = require('exceljs');
const { calculateRows } = require('./spreadsheet-formulas');
const artifactFormats = { document: ['docx', 'pdf', 'txt', 'md'], presentation: ['pptx'], spreadsheet: ['xlsx'] };

function normalizeArtifact(input) {
  const kind = ['document', 'presentation', 'spreadsheet'].includes(input?.kind) ? input.kind : 'document';
  const title = String(input?.title || 'Untitled').trim().slice(0, 140) || 'Untitled';
  if (kind === 'document') return { kind, title, body: String(input?.body || '').slice(0, 160000) };
  if (kind === 'presentation') {
    const slides = (Array.isArray(input?.slides) ? input.slides : []).slice(0, 40).map(slide => ({
      title: String(slide.title || 'Slide').slice(0, 160),
      bullets: (Array.isArray(slide.bullets) ? slide.bullets : []).slice(0, 10).map(item => String(item).slice(0, 500)),
      notes: String(slide.notes || '').slice(0, 4000)
    }));
    if (!slides.length) throw new Error('Add at least one slide.');
    return { kind, title, slides };
  }
  const rows = (Array.isArray(input?.rows) ? input.rows : []).slice(0, 1000).map(row =>
    (Array.isArray(row) ? row : []).slice(0, 40).map(value => {
      if (value && typeof value === 'object') {
        if (typeof value.formula !== 'string' || !value.formula.trim() || value.formula.length > 500) throw Error('Invalid spreadsheet formula.');
        return { formula: value.formula.trim().replace(/^=/, '') };
      }
      return typeof value === 'number' && Number.isFinite(value) ? value : String(value ?? '').slice(0, 1000);
    }));
  if (!rows.length) throw new Error('Add at least one row.');
  return { kind, title, rows };
}
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
async function makePdf(artifact) {
  const paragraphs = artifact.body.split(/\r?\n/).map(line => '<p>' + (escapeHtml(line) || '&nbsp;') + '</p>').join('');
  const html = '<!doctype html><meta charset="utf-8"><style>@page{size:A4;margin:22mm}body{font:11pt/1.55 Arial,sans-serif;color:#232638}h1{font-size:20pt}p{margin:0 0 8pt;white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>' + escapeHtml(artifact.title) + '</h1>' + paragraphs;
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try { await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); return await window.webContents.printToPDF({ printBackground: true, pageSize: 'A4' }); }
  finally { window.destroy(); }
}
async function renderArtifact(artifact, format) {
  if (artifact.kind === 'document') {
    if (format === 'txt' || format === 'md') return Buffer.from(artifact.body, 'utf8');
    if (format === 'pdf') return makePdf(artifact);
    if (format === 'docx') {
      const doc = new Document({ sections: [{ children: [
        new Paragraph({ text: artifact.title, heading: HeadingLevel.TITLE }),
        ...artifact.body.split(/\r?\n/).map(line => new Paragraph(line || ' '))
      ] }] });
      return Packer.toBuffer(doc);
    }
  }
  if (artifact.kind === 'presentation' && format === 'pptx') {
    const deck = new PptxGenJS(); deck.layout = 'LAYOUT_WIDE'; deck.subject = artifact.title;
    for (const [index, item] of artifact.slides.entries()) {
      const slide = deck.addSlide(); slide.background = { color: 'F8F7FF' };
      slide.addText(item.title, { x: 0.6, y: 0.45, w: 12, h: 0.85, fontSize: 29, bold: true, color: '34275F', fit: 'shrink' });
      const count = Math.max(1, item.bullets.length), height = Math.min(0.7, 5.1 / count);
      item.bullets.forEach((bullet, i) => slide.addText(bullet, { x: 0.8, y: 1.55 + i * height, w: 11.6, h: height, fontSize: 19, color: '25223A', bullet: { indent: 20 }, fit: 'shrink' }));
      slide.addText(String(index + 1), { x: 12.1, y: 7.0, w: 0.5, h: 0.25, fontSize: 10, color: '766C99' });
      if (item.notes) slide.addNotes(item.notes);
    }
    return Buffer.from(await deck.write({ outputType: 'nodebuffer' }));
  }
  if (artifact.kind === 'spreadsheet' && format === 'xlsx') {
    const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Sheet 1');
    const formulas = calculateRows(artifact.rows);
    artifact.rows.forEach(row => sheet.addRow(row));
    for (const item of formulas) sheet.getCell(item.row, item.column).value = { formula: item.formula, result: item.result };
    sheet.getRow(1).font = { bold: true };
    sheet.columns.forEach(column => { column.width = 20; });
    const bytes = Buffer.from(await book.xlsx.writeBuffer());
    if (formulas.length) {
      const check = new ExcelJS.Workbook(); await check.xlsx.load(bytes);
      for (const item of formulas) {
        const value = check.worksheets[0].getCell(item.row, item.column).value;
        if (value?.formula !== item.formula || value?.result !== item.result) throw Error('Exported spreadsheet formula verification failed.');
      }
    }
    return bytes;
  }
  throw new Error('That format does not match the artifact.');
}
function registerArtifacts(getWindow) {
  ipcMain.handle('fluffy:artifact:save', async (_event, payload) => {
    const artifact = normalizeArtifact(payload?.artifact), format = String(payload?.format || '');
    if (!artifactFormats[artifact.kind].includes(format)) throw new Error('Choose a supported export format.');
    const picked = await dialog.showSaveDialog(getWindow(), {
      title: 'Save ' + artifact.kind, defaultPath: artifact.title.replace(/[<>:"/\\|?*]/g, '_') + '.' + format,
      filters: [{ name: format.toUpperCase() + ' file', extensions: [format] }]
    });
    if (picked.canceled || !picked.filePath) return null;
    const bytes = await renderArtifact(artifact, format);
    await fs.promises.writeFile(picked.filePath, bytes);
    const actual = await fs.promises.readFile(picked.filePath);
    if (!actual.equals(bytes)) throw Error('The file was saved, but its contents could not be verified. Inspect it before retrying.');
    return { path: picked.filePath, verified: true };
  });
}
module.exports = { registerArtifacts, normalizeArtifact, renderArtifact, artifactFormats };
