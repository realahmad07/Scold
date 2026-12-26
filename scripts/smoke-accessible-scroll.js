'use strict';
// Verify semantic scrolling against a disposable Windows form.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
if (process.platform !== 'win32' || !process.argv.includes('--live')) throw Error('Run on Windows with --live.');
const root = path.resolve(__dirname, '..'), work = path.join(root, 'work');
const compiler = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const helper = path.join(root, 'native', 'FluffyDesktop.exe');
fs.mkdirSync(work, { recursive: true });
const dir = fs.mkdtempSync(path.join(work, 'accessible-scroll-'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(read, label) {
  for (let i = 0; i < 100; i++) { const value = read(); if (value) return value; await sleep(100); }
  throw Error('Timed out waiting for ' + label + '.');
}
function runHelper(job) {
  return new Promise((resolve, reject) => {
    const child = spawn(helper, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let err = ''; child.stdout.resume(); child.stderr.on('data', data => { err += data; });
    const timer = setTimeout(() => { child.kill(); reject(Error('Desktop helper timed out.')); }, 15000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(Error(err || 'Desktop helper failed.')); });
    child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify(job) + '\n');
  });
}
async function main() {
  let fixture;
  try {
    const source = path.join(dir, 'fixture.cs'), exe = path.join(dir, 'fixture.exe'), position = path.join(dir, 'position.txt');
    fs.writeFileSync(source, `using System; using System.IO; using System.Windows.Forms;
class Fixture { [STAThread] static void Main(string[] args) {
  var form = new Form { Text="Scold scroll fixture", Width=460, Height=220, ShowInTaskbar=false };
  var list = new ListBox { AccessibleName="Scold scroll list", Dock=DockStyle.Fill };
  for (int i=0; i<100; i++) list.Items.Add("Item " + i);
  var send = new Button { Text="Send message", AccessibleName="Send message", Dock=DockStyle.Bottom };
  send.Click += delegate { File.WriteAllText(args[0] + ".clicked", "clicked"); };
  form.Controls.Add(list); form.Controls.Add(send);
  var timer = new Timer { Interval=100 }; timer.Tick += delegate {
    if (File.Exists(args[0] + ".focus")) { send.Focus(); if (send.Focused) File.WriteAllText(args[0] + ".focused", "focused"); }
    File.WriteAllText(args[0], list.TopIndex.ToString());
  }; timer.Start();
  form.Shown += delegate { Console.WriteLine("HANDLE=" + form.Handle.ToInt64()); Console.Out.Flush(); };
  Application.Run(form);
} }`);
    execFileSync(compiler, ['/nologo', '/target:exe', '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/out:' + exe, source], { windowsHide: true });
    fixture = spawn(exe, [position], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; fixture.stdout.setEncoding('utf8'); fixture.stdout.on('data', data => { output += data; }); fixture.stderr.resume();
    const handle = await waitFor(() => output.match(/HANDLE=(\d+)/)?.[1], 'fixture window');
    const elements = execFileSync(helper, ['--elements-window', handle, '1000', '600'], { windowsHide: true, encoding: 'utf8', timeout: 10000 })
      .trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
    const control = elements.find(item => item.name === 'Scold scroll list');
    if (!control) throw Error('The fixture list was not exposed.');
    const readPosition = () => { try { return Number(fs.readFileSync(position, 'utf8')); } catch { return 0; } };
    await waitFor(() => fs.existsSync(position), 'initial scroll position');
    const job = { windowHandle: handle, width: 1000, height: 600, actions: [{ type: 'uia_scroll', elementId: control.id, expectedName: control.name, direction: 'down', amount: 2 }] };
    await runHelper(job);
    await waitFor(() => readPosition() > 0, 'independent scroll position');
    let rejected = false;
    try { await runHelper({ ...job, backgroundControl: true, strictBackground: true }); } catch (error) { rejected = /foreground/.test(error.message); }
    if (!rejected) throw Error('Strict background scrolling was not rejected.');
    fs.writeFileSync(position + '.focus', 'focus');
    await waitFor(() => fs.existsSync(position + '.focused'), 'focused sensitive button');
    let guarded = false;
    try { await runHelper({ windowHandle: handle, width: 1000, height: 600, actions: [{ type: 'key', key: 'ENTER' }] }); }
    catch (error) { guarded = /exact-action review/.test(error.message); }
    if (!guarded || fs.existsSync(position + '.clicked')) throw Error('Sensitive keyboard activation was not blocked.');
    console.log(JSON.stringify({ passed: true, scrollVerified: true, strictBackgroundRejected: true, sensitiveEnterBlocked: true }));
  } finally {
    if (fixture && fixture.exitCode === null) { const closed = once(fixture, 'close'); fixture.kill(); await closed; }
    if (path.dirname(path.resolve(dir)) === path.resolve(work)) fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
