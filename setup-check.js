'use strict';
const fs = require('node:fs/promises');
// Reports what is ready and how to fix the rest. It never returns a key.
async function checkSetup({ platform = process.platform, settings, hasKey, testModel, helperPaths = [], findBrowser, speechLanguages, guardStatus = () => null,
  secureStorage = true, exists = path => fs.access(path) }) {
  const checks = [];
  const add = (id, label, state, detail) => checks.push({ id, label, state, detail });
  const windows = platform === 'win32';
  if (settings.provider !== 'local' && !await hasKey(settings.provider))
    add('model', 'AI model', 'fix', 'No API key is saved for ' + settings.provider + '. Add one under AI provider in Settings.');
  else {
    try { const result = await testModel(); add('model', 'AI model', 'ok', settings.provider + ' answered in ' + result.ms + ' ms.'); }
    catch (error) { add('model', 'AI model', 'fix', String(error.message || error).slice(0, 240)); }
  }
  if (!settings.roleModels?.[settings.provider]?.fast)
    add('fast', 'Fast decision model', 'optional', 'Not set. A small, quick model here speeds up simple requests and checks unclear buttons.');
  else add('fast', 'Fast decision model', 'ok', settings.roleModels[settings.provider].fast);
  try { await findBrowser(); add('browser', 'Browser control', 'ok', 'Chrome or Edge was found.'); }
  catch { add('browser', 'Browser control', 'fix', 'Install Chrome or Edge to use browser tasks.'); }
  if (!secureStorage) add('storage', 'Key storage', 'fix', 'This system has no secure key storage available, so API keys cannot be saved.');
  if (windows) {
    const missing = [];
    for (const path of helperPaths) { try { await exists(path); } catch { missing.push(path.split(/[\\/]/).pop()); } }
    add('desktop', 'Desktop control', missing.length ? 'fix' : 'ok', missing.length
      ? 'Missing ' + missing.join(', ') + '. Reinstall Scold, or check whether your antivirus removed it.' : 'The Windows helpers are installed.');
    if (guardStatus() === false) add('guard', 'Escape twice to stop', 'fix', 'The input helper could not start. Use Ctrl+Shift+Backspace to stop a task.');
    try {
      const languages = await speechLanguages();
      add('speech', 'Windows speech', languages.length ? 'ok' : 'fix', languages.length ? 'Installed: ' + languages.slice(0, 5).join(', ')
        : 'No speech language is installed. Add one in Windows Settings, or choose another speech engine.');
    } catch { add('speech', 'Windows speech', 'fix', 'Windows speech languages could not be listed.'); }
  } else add('desktop', 'Desktop control', 'unsupported', 'Controlling other apps, Office editing and Windows speech need Windows. Chat, files, connected services and browser tasks work here.');
  return { platform, checks, ready: checks.every(item => item.state !== 'fix') };
}
module.exports = { checkSetup };
