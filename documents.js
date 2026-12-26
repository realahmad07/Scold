const fs = require('node:fs');
const path = require('node:path');
const { ipcMain, dialog, shell, app } = require('electron');

let pdfLibrary;
const readable = ['txt', 'md', 'csv', 'json', 'docx', 'pdf', 'xlsx', 'pptx'];
let chosenFolder = null;
const { AppCatalog, launchCatalogApp, publicApp } = require('./windows-apps');
const appCatalog = new AppCatalog();
async function extractDocumentText(buffer, extension) {
  const ext = extension.toLowerCase().replace(/^\./, '');
  if (['txt', 'md', 'csv', 'json'].includes(ext)) return buffer.toString('utf8').slice(0, 160000);
  if (ext === 'docx') {
    const mammoth = require('mammoth');
    return String((await mammoth.extractRawText({ buffer })).value || '').slice(0, 160000);
  }
  if (ext === 'pptx') {
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(buffer);
    const slides = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => Number(a.match(/(\d+)\.xml/)[1]) - Number(b.match(/(\d+)\.xml/)[1])).slice(0, 100);
    const decode = text => text.replace(/&(?:amp|lt|gt|quot|apos);/g, entity =>
      ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" })[entity]);
    const content = [];
    for (const [index, name] of slides.entries()) {
      const xml = await zip.file(name).async('string');
      content.push('Slide ' + (index + 1) + '\n' + [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map(m => decode(m[1])).join('\n'));
    }
    return content.join('\n\n').slice(0, 160000);
  }
  if (ext === 'xlsx') {
    const ExcelJS = require('exceljs');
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

const appAliases = {
  chrome: 'chrome', 'google chrome': 'chrome', 'chrome browser': 'chrome',
  edge: 'edge', 'microsoft edge': 'edge', firefox: 'firefox',
  'visual studio code': 'visual studio code', vscode: 'visual studio code', code: 'visual studio code',
  notepad: 'notepad', calculator: 'calculator', explorer: 'explorer',
  word: 'word', excel: 'excel', powerpoint: 'powerpoint'
};
function normalizeAppName(value) {
  return String(value || '').toLowerCase().replace(/\.(lnk|url|exe)$/i, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
async function findStartMenuShortcut(query) {
  const roots = [
    process.env.APPDATA && path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    process.env.ProgramData && path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  ].filter(Boolean);
  const wanted = normalizeAppName(query);
  const files = [];
  async function visit(folder, depth) {
    if (depth > 4 || files.length > 800) return;
    let entries;
    try { entries = await fs.promises.readdir(folder, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) await visit(file, depth + 1);
      else if (/\.(lnk|url|exe)$/i.test(entry.name)) files.push(file);
      if (files.length > 800) break;
    }
  }
  for (const root of roots) await visit(root, 0);
  const tokens = wanted.split(' ').filter(Boolean);
  const ranked = files.map(file => {
    const label = normalizeAppName(path.basename(file));
    const overlap = tokens.filter(token => label.includes(token)).length;
    const score = label === wanted ? 100 : label.startsWith(wanted) ? 90 : label.includes(wanted) ? 80 : overlap / Math.max(1, tokens.length) * 60;
    return { file, label, score };
  }).filter(item => item.score >= 45).sort((a, b) => b.score - a.score);
  return ranked[0]?.file || null;
}
async function openInstalledApplication(requestedName, selectedId = '') {
  if (selectedId) {
    const match = await appCatalog.resolve('', selectedId);
    if (!match.item) throw new Error(match.error);
    return launchCatalogApp(match.item, target => shell.openPath(target));
  }
  const name = normalizeAppName(requestedName);
  if (!name || name.length > 100) throw new Error('Tell Scold the name of the application to open.');
  const alias = appAliases[name] || name;
  if (alias === 'explorer') {
    await shell.openPath(app.getPath('documents'));
    return { opened: 'File Explorer', location: app.getPath('documents') };
  }
  const packagedApps = {
    notepad: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App',
    calculator: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App',
    word: 'Microsoft.Office.WINWORD.EXE.15',
    excel: 'Microsoft.Office.EXCEL.EXE.15',
    powerpoint: 'Microsoft.Office.POWERPNT.EXE.15'
  };
  if (packagedApps[alias]) {
    const { spawn } = require('node:child_process');
    const child = spawn('explorer.exe', ['shell:AppsFolder\\' + packagedApps[alias]], { detached: true, windowsHide: true, stdio: 'ignore' });
    child.unref();
    return { opened: alias, launchRequested: true };
  }
  const executableRoots = [
    process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA
  ].filter(Boolean);
  const executablePaths = {
    chrome: executableRoots.flatMap(root => [path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(root, 'Chromium', 'Application', 'chrome.exe')]),
    edge: executableRoots.map(root => path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    firefox: executableRoots.map(root => path.join(root, 'Mozilla Firefox', 'firefox.exe')),
    'visual studio code': executableRoots.flatMap(root => [path.join(root, 'Microsoft VS Code', 'Code.exe'), path.join(root, 'Programs', 'Microsoft VS Code', 'Code.exe')])
  };
  for (const candidate of executablePaths[alias] || []) {
    try {
      await fs.promises.access(candidate);
      const { spawn } = require('node:child_process');
      const child = spawn(candidate, [], { detached: true, windowsHide: false, stdio: 'ignore' });
      child.unref();
      return { opened: alias, launchRequested: true };
    } catch {}
  }
  const match = await appCatalog.resolve(requestedName);
  if (match.item) return launchCatalogApp(match.item, target => shell.openPath(target));
  const candidates = (match.candidates || []).map(publicApp);
  if (candidates.length) throw new Error(match.error + ' Matches: ' + candidates.map(x => x.name).join(', ') + '. Use find_apps to select one.');
  throw new Error('No installed application matched "' + requestedName + '". Use find_apps with a shorter name or choose an application.');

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
  ipcMain.handle('fluffy:files:pick-open', async () => {
    const picked = await dialog.showOpenDialog(getWindow(), { title: 'Choose a file to open', properties: ['openFile'] });
    if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
    const error = await shell.openPath(picked.filePaths[0]);
    if (error) throw new Error(error);
    return { launchRequested: true, name: path.basename(picked.filePaths[0]) };
  });
  ipcMain.handle('fluffy:files:open-folder-file', async (_event, name) => {
    if (!chosenFolder || typeof name !== 'string' || path.basename(name) !== name) throw new Error('Choose a folder and a file name first.');
    const file = path.join(chosenFolder, name);
    if (!(await fs.promises.stat(file)).isFile()) throw new Error('Choose a file in the selected folder.');
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
    return { launchRequested: true, name };
  });
  ipcMain.handle('fluffy:files:read-folder', async (_event, name) => {
    if (!chosenFolder || typeof name !== 'string' || path.basename(name) !== name) throw new Error('Choose a folder and a file name first.');
    return readDocument(path.join(chosenFolder, name));
  });
  ipcMain.handle('fluffy:files:find-apps', async (_event, query, refresh) => appCatalog.search(String(query || '').slice(0,120), refresh === true));
  ipcMain.handle('fluffy:files:open-app', async (_event, requestedName, selectedId) => {
    const name = String(requestedName || '').trim();
    if (name.toLowerCase() === 'choose') {
      const picked = await dialog.showOpenDialog(getWindow(), { title: 'Choose a Windows application', properties: ['openFile'], filters: [{ name: 'Windows applications', extensions: ['exe'] }] });
      if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
      const error = await shell.openPath(picked.filePaths[0]);
      if (error) throw new Error(error);
      return { opened: path.basename(picked.filePaths[0]).replace(/\.exe$/i, ''), launchRequested: true };
    }
    return openInstalledApplication(name, String(selectedId || '').slice(0,60));
  });
  ipcMain.handle('fluffy:files:open-url', async (_event, value) => {
    const url = new URL(String(value));
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Use a web address.');
    await shell.openExternal(url.toString()); return { opened: url.toString() };
  });
}
module.exports = { registerDocuments, extractDocumentText, getChosenFolder: () => chosenFolder,
  warmAppCatalog: () => appCatalog.list(), searchInstalledApps: query => appCatalog.search(String(query || '').slice(0, 120)) };
