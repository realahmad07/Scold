const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.platform !== 'win32') process.exit(0);
const windows = process.env.WINDIR || 'C:\\Windows';
const compiler = ['Framework64', 'Framework']
  .map(name => path.join(windows, 'Microsoft.NET', name, 'v4.0.30319', 'csc.exe'))
  .find(file => fs.existsSync(file));
const speechRoot = path.join(windows, 'Microsoft.NET', 'assembly', 'GAC_MSIL', 'System.Speech');
const speech = fs.existsSync(speechRoot)
  ? fs.readdirSync(speechRoot).map(dir => path.join(speechRoot, dir, 'System.Speech.dll')).find(file => fs.existsSync(file))
  : null;
if (!compiler || !speech) throw new Error('Windows .NET Framework and System.Speech are required to build the native helpers.');
const native = path.join(__dirname, 'native');
fs.mkdirSync(native, { recursive: true });
const wpf = path.join(path.dirname(compiler), 'WPF');
for (const [name, references] of [
  ['FluffyVoice', [speech]],
  ['FluffyDesktop', ['System.Web.Extensions.dll', 'System.Drawing.dll', path.join(wpf, 'UIAutomationClient.dll'), path.join(wpf, 'UIAutomationTypes.dll'), path.join(wpf, 'WindowsBase.dll')]],
  ['FluffyGuard', []],
  ['FluffyOffice', ['System.Web.Extensions.dll', 'Microsoft.CSharp.dll']]
]) {
  execFileSync(compiler, [
    '/nologo', '/target:exe', '/optimize+',
    ...references.map(reference => '/reference:' + reference),
    '/out:' + path.join(native, name + '.exe'), path.join(native, name + '.cs')
  ], { stdio: 'inherit', windowsHide: true });
}
