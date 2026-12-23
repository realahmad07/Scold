const fs = require('node:fs');
const path = require('node:path');
const mammoth = require('mammoth');
const ExcelJS = require('exceljs');
const { ipcMain, dialog, shell, app } = require('electron');

let pdfLibrary;
const readable = ['txt', 'md', 'csv', 'json', 'docx', 'pdf', 'xlsx'];
let chosenFolder = null;
async function extractDocumentText(buffer, extension) {
  const ext = extension.toLowerCase().replace(/^\./, '');
  if (['txt', 'md', 'csv', 'json'].includes(ext)) return buffer.toString('utf8').slice(0, 160000);
  if (ext === 'docx') return String((await mammoth.extractRawText({ buffer })).value || '').slice(0, 160000);
  if (ext === 'xlsx') {
    const book = new ExcelJS.Workbook(); await book.xlsx.load(buffer);
    const lines = [];
    book.eachSheet(sheet => {
      lines.push('[' + sheet.name + ']');
      sheet.eachRow({ includeEmpty: false }, row => lines.push(row.values.slice(1).map(value => typeof value === 'object' && value ? (value.text || value.result || '') : String(value ?? '')).join('\t')));
    });
    return lines.join('\n').slice(0, 160000);
  }
  if (ext === 'pdf') {
    pdfLibrary ??= import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdfjs = await pdfLibrary;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, verbosity: 0 }).promise;
    const pages = [];
    try {
      for (let i = 1; i <= Math.min(pdf.numPages, 100); i++) {
        const page = await pdf.getPage(i), content = await page.getTextContent();
        pages.push(content.items.map(item => item.str || '').join(' '));
        if (pages.join('\n').length >= 160000) break;
      }
      return pages.join('\n').slice(0, 160000);
    } finally { await pdf.destroy(); }
  }
  throw new Error('This file format is not supported.');
}
async function readDocument(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!readable.includes(ext)) throw new Error('Choose a supported text, Word, PDF, or Excel file.');
  const stat = await fs.promises.stat(file);
  if (!stat.isFile() || stat.size > 15 * 1024 * 1024) throw new Error('Choose a file smaller than 15 MB.');
  const text = await extractDocumentText(await fs.promises.readFile(file), ext);
  if (!text.trim()) throw new Error('No readable text was found. Scanned PDFs need OCR first.');
  return { name: path.basename(file), text };
}
function registerDocuments(getWindow) {
  ipcMain.handle('fluffy:files:pick', async () => {
    const picked = await dialog.showOpenDialog(getWindow(), { title: 'Choose a file for Fluffy', properties: ['openFile'], filters: [{ name: 'Readable documents', extensions: readable }] });
    if (picked.canceled || !picked.filePaths[0]) return null;
    return readDocument(picked.filePaths[0]);
  });
  ipcMain.handle('fluffy:files:folder', async () => {
    const picked = await dialog.showOpenDialog(getWindow(), { title: 'Choose a folder to list', properties: ['openDirectory'] });
    if (picked.canceled || !picked.filePaths[0]) return null;
    chosenFolder = picked.filePaths[0];
    const entries = await fs.promises.readdir(chosenFolder, { withFileTypes: true });
    return { name: path.basename(chosenFolder), entries: entries.slice(0, 200).map(item => ({ name: item.name, directory: item.isDirectory() })) };
  });
  ipcMain.handle('fluffy:files:read-folder', async (_event, name) => {
    if (!chosenFolder || typeof name !== 'string' || path.basename(name) !== name) throw new Error('Choose a folder and a file name first.');
    return readDocument(path.join(chosenFolder, name));
  });
  ipcMain.handle('fluffy:files:open-app', async (_event, name) => {
    if (name === 'choose') {
      const picked = await dialog.showOpenDialog(getWindow(), { title: 'Choose a Windows application', properties: ['openFile'], filters: [{ name: 'Windows applications', extensions: ['exe'] }] });
      if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
      const error = await shell.openPath(picked.filePaths[0]); if (error) throw new Error(error);
      return { opened: 'Selected application' };
    }
    if (name === 'explorer') { await shell.openPath(app.getPath('documents')); return { opened: 'Documents' }; }
    const ids = {
      notepad: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App',
      calculator: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App',
      word: 'Microsoft.Office.WINWORD.EXE.15',
      excel: 'Microsoft.Office.EXCEL.EXE.15',
      powerpoint: 'Microsoft.Office.POWERPNT.EXE.15'
    };
    if (!Object.hasOwn(ids, name)) throw new Error('Choose an application from the available list.');
    const { spawn } = require('node:child_process');
    const child = spawn('explorer.exe', ['shell:AppsFolder\\' + ids[name]], { detached: true, windowsHide: true, stdio: 'ignore' });
    child.unref(); return { opened: name };
  });
  ipcMain.handle('fluffy:files:open-url', async (_event, value) => {
    const url = new URL(String(value));
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Use a web address.');
    await shell.openExternal(url.toString()); return { opened: url.toString() };
  });
}
module.exports = { registerDocuments, extractDocumentText, getChosenFolder: () => chosenFolder };
