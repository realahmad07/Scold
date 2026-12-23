const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.platform !== 'win32') process.exit(0);
const windows = process.env.WINDIR || 'C:\\Windows';
const compilers = ['Framework64', 'Framework'].map(name => path.join(windows, 'Microsoft.NET', name, 'v4.0.30319', 'csc.exe'));
const compiler = compilers.find(file => fs.existsSync(file));
const speechRoot = path.join(windows, 'Microsoft.NET', 'assembly', 'GAC_MSIL', 'System.Speech');
const speech = fs.existsSync(speechRoot)
  ? fs.readdirSync(speechRoot).map(dir => path.join(speechRoot, dir, 'System.Speech.dll')).find(file => fs.existsSync(file))
  : null;
if (!compiler || !speech) throw new Error('Windows .NET Framework and System.Speech are required to build local voice typing.');
const native = path.join(__dirname, 'native');
fs.mkdirSync(native, { recursive: true });
execFileSync(compiler, ['/nologo', '/target:exe', '/optimize+', `/reference:${speech}`, `/out:${path.join(native, 'FluffyVoice.exe')}`, path.join(native, 'FluffyVoice.cs')], { stdio: 'inherit', windowsHide: true });
