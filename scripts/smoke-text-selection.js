'use strict';
// Opens a disposable Windows form and checks the selected text independently.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
if (process.platform !== 'win32' || !process.argv.includes('--live')) throw Error('Run on Windows with --live.');
const root = path.resolve(__dirname, '..'), work = path.join(root, 'work');
const compiler = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const helper = path.join(root, 'native', 'FluffyDesktop.exe');
fs.mkdirSync(work, { recursive: true });
const dir = fs.mkdtempSync(path.join(work, 'text-selection-'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(read, label) {
  for (let i = 0; i < 100; i++) { const value = read(); if (value) return value; await sleep(100); }
  throw Error('Timed out waiting for ' + label + '.');
}
function runHelper(job) {
  return new Promise((resolve, reject) => {
    const child = spawn(helper, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(Error('Desktop helper timed out.')); }, 15000);
    child.stdout.on('data', b => { out += b; }); child.stderr.on('data', b => { err += b; });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(out) : reject(Error(err || 'Desktop helper failed.')); });
    child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify(job) + '\n');
  });
}
async function main() {
  let fixture;
  try {
    const source = path.join(dir, 'fixture.cs'), exe = path.join(dir, 'fixture.exe'), selection = path.join(dir, 'selection.txt');
    fs.writeFileSync(source, `using System; using System.IO; using System.Windows.Forms;
class Fixture { [STAThread] static void Main(string[] args) {
  var form = new Form { Text="Scold text selection fixture", Width=460, Height=220, ShowInTaskbar=false };
  var edit = new RichTextBox { AccessibleName="Scold selection text", Dock=DockStyle.Fill,
    Text="First repeated phrase. Unique selection target. Second repeated phrase. aaaa" };
  form.Controls.Add(edit); edit.SelectionChanged += delegate { File.WriteAllText(args[0], edit.SelectedText); };
  form.Shown += delegate { Console.WriteLine("HANDLE=" + form.Handle.ToInt64()); Console.Out.Flush(); };
  Application.Run(form);
} }`);
    execFileSync(compiler, ['/nologo', '/target:exe', '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/out:' + exe, source], { windowsHide: true });
    fixture = spawn(exe, [selection], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; fixture.stdout.setEncoding('utf8'); fixture.stdout.on('data', data => { output += data; });
    fixture.stderr.resume();
    const handle = await waitFor(() => output.match(/HANDLE=(\d+)/)?.[1], 'fixture window');
    const elements = execFileSync(helper, ['--elements-window', handle, '1000', '600'], { windowsHide: true, encoding: 'utf8', timeout: 10000 })
      .trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
    const control = elements.find(item => item.name === 'Scold selection text');
    if (!control) throw Error('The fixture text control was not exposed.');
    const action = { type: 'uia_select_text', elementId: control.id, expectedName: control.name, text: 'Unique selection target' };
    const job = { windowHandle: handle, width: 1000, height: 600, backgroundControl: true, actions: [action] };
    await runHelper(job);
    await waitFor(() => fs.existsSync(selection) && fs.readFileSync(selection, 'utf8') === action.text, 'selected text');
    let rejected = false;
    try { await runHelper({ ...job, actions: [{ ...action, text: 'repeated phrase' }] }); } catch (error) { rejected = /more than once/.test(error.message); }
    if (!rejected) throw Error('An ambiguous text selection was not rejected.');
    let overlapRejected = false;
    try { await runHelper({ ...job, actions: [{ ...action, text: 'aaa' }] }); } catch (error) { overlapRejected = /more than once/.test(error.message); }
    if (!overlapRejected) throw Error('An overlapping text selection was not rejected.');
    console.log(JSON.stringify({ passed: true, selectionVerified: true, ambiguousSelectionRejected: true, overlappingSelectionRejected: true }));
  } finally {
    if (fixture && fixture.exitCode === null) { const closed = once(fixture, 'close'); fixture.kill(); await closed; }
    if (path.dirname(path.resolve(dir)) === path.resolve(work)) fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
