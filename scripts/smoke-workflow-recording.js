'use strict';
// Creates an off-screen WinForms fixture, records UI Automation events, and verifies that text is absent.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const root = path.resolve(__dirname, '..');
if (process.platform !== 'win32') throw Error('Run the workflow recording smoke test on Windows.');
const native = path.join(root, 'native', 'FluffyDesktop.exe');
if (!fs.existsSync(native)) throw Error('Build the Windows helpers first with npm run prestart.');
const windows = process.env.WINDIR || 'C:\\Windows';
const csc = ['Framework64', 'Framework'].map(name => path.join(windows, 'Microsoft.NET', name, 'v4.0.30319', 'csc.exe')).find(fs.existsSync);
if (!csc) throw Error('Windows .NET Framework C# compiler is unavailable.');
const wpf = path.join(path.dirname(csc), 'WPF');
const refs = ['System.Windows.Forms.dll', 'System.Drawing.dll', path.join(wpf, 'UIAutomationClient.dll'),
  path.join(wpf, 'UIAutomationTypes.dll'), path.join(wpf, 'WindowsBase.dll')];
const work = path.join(root, 'work'); fs.mkdirSync(work, { recursive: true });
const dir = fs.mkdtempSync(path.join(work, 'workflow-recording-smoke-'));
const fixtureSource = String.raw`using System; using System.Windows.Forms;
class WorkflowFixture { [STAThread] static void Main() {
  var form = new Form { Text="Scold workflow recording fixture", Width=340, Height=150, Left=-1600, Top=-1200, ShowInTaskbar=false };
  var edit = new TextBox { Name="referenceField", AccessibleName="private demo typed content", Left=12, Top=12, Width=280 };
  var save = new Button { Name="saveButton", AccessibleName="Save", Text="Save", Left=12, Top=48, Width=90 };
  form.Controls.Add(edit); form.Controls.Add(save);
  form.Shown += delegate { Console.WriteLine("HANDLE=" + form.Handle.ToInt64()); Console.Out.Flush(); };
  Application.Run(form);
} }`;
const triggerSource = String.raw`using System; using System.Windows.Automation;
class WorkflowTrigger { static void Main(string[] args) {
  var root=AutomationElement.FromHandle(new IntPtr(Int64.Parse(args[0])));
  var edit=root.FindFirst(TreeScope.Descendants,new PropertyCondition(AutomationElement.AutomationIdProperty,"referenceField"));
  var save=root.FindFirst(TreeScope.Descendants,new PropertyCondition(AutomationElement.AutomationIdProperty,"saveButton"));
  if(edit==null || save==null) throw new Exception("Fixture controls were not exposed through UI Automation.");
  ((ValuePattern)edit.GetCurrentPattern(ValuePattern.Pattern)).SetValue("private demo typed content");
  ((InvokePattern)save.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
} }`;
function compile(file, output) {
  execFileSync(csc, ['/nologo', '/target:exe', '/optimize+', ...refs.map(ref => '/reference:' + ref), '/out:' + output, file],
    { stdio: 'inherit', windowsHide: true });
}
function readLines(stream, onLine) {
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    pending += chunk;
    const lines = pending.split(/\r?\n/); pending = lines.pop() || '';
    for (const line of lines) if (line.trim()) onLine(line.trim());
  });
}
function waitFor(predicate, timeoutMs, description) {
  return new Promise((resolve, reject) => {
    const started = Date.now(), timer = setInterval(() => {
      const value = predicate();
      if (value) { clearInterval(timer); resolve(value); }
      else if (Date.now() - started > timeoutMs) { clearInterval(timer); reject(Error('Timed out waiting for ' + description + '.')); }
    }, 20);
  });
}
async function stopChild(child) {
  if (!child || child.exitCode != null || child.signalCode != null) return true;
  const closed = once(child, 'close').then(() => true, () => false);
  child.kill();
  return Promise.race([closed, new Promise(resolve => setTimeout(() => resolve(false), 3000))]);
}
async function run() {
  const fixturePath = path.join(dir, 'fixture.cs'), triggerPath = path.join(dir, 'trigger.cs');
  const fixtureExe = path.join(dir, 'fixture.exe'), triggerExe = path.join(dir, 'trigger.exe');
  fs.writeFileSync(fixturePath, fixtureSource); fs.writeFileSync(triggerPath, triggerSource);
  compile(fixturePath, fixtureExe); compile(triggerPath, triggerExe);
  const fixture = spawn(fixtureExe, [], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let handle = '', fixtureError = '';
  fixture.stderr.setEncoding('utf8'); fixture.stderr.on('data', chunk => { fixtureError += chunk; });
  readLines(fixture.stdout, line => { const match = line.match(/^HANDLE=(\d+)$/); if (match) handle = match[1]; });
  let recorder, recorderError = '', events = [], ready = false;
  try {
    await waitFor(() => handle, 8000, 'fixture window');
    recorder = spawn(native, ['--record-window', handle], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    recorder.stderr.setEncoding('utf8'); recorder.stderr.on('data', chunk => { recorderError += chunk; });
    readLines(recorder.stdout, line => {
      let item; try { item = JSON.parse(line); } catch { return; }
      if (item.ready) ready = true;
      else if (item.type === 'click' || item.type === 'field') events.push(item);
    });
    await waitFor(() => ready, 8000, 'UI Automation recorder startup');
    const trigger = spawn(triggerExe, [handle], { windowsHide: true, stdio: 'ignore' });
    const [code] = await once(trigger, 'close');
    if (code !== 0) throw Error('Fixture UI Automation trigger failed.');
    await new Promise(resolve => setTimeout(resolve, 200));
    recorder.stdin.write('stop\n');
    const [recordCode] = await once(recorder, 'close');
    if (recordCode !== 0) throw Error(recorderError.trim() || 'The recorder helper failed.');
    if (!events.some(item => item.type === 'field' && item.name === 'Text field' && item.automationId === 'referenceField'))
      throw Error('The field-change event was not recorded. ' + recorderError.trim());
    if (!events.some(item => item.type === 'click' && item.name === 'Save'))
      throw Error('The button-invoked event was not recorded. ' + recorderError.trim());
    if (JSON.stringify(events).includes('private demo typed content')) throw Error('The recorder captured field contents.');
    console.log(JSON.stringify({ passed:true, events:events.map(({type,name,role,automationId})=>({type,name,role,automationId})),
      recordedTypedValue:false, scope:'off-screen disposable WinForms fixture' }, null, 2));
  } finally {
    const recorderClosed = await stopChild(recorder);
    const fixtureClosed = await stopChild(fixture);
    const resolved = path.resolve(dir), allowed = path.resolve(work) + path.sep;
    if (resolved.startsWith(allowed) && recorderClosed && fixtureClosed) fs.rmSync(resolved, { recursive:true, force:true });
    else if (!recorderClosed || !fixtureClosed) console.error('A test process did not stop; its ignored fixture files were left under work/.');
    if (fixtureError.trim()) process.stderr.write(fixtureError.trim() + '\n');
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
