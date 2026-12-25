'use strict';
// Run on an independently hosted machine with Node 22+ and Chromium.
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { BrowserController } = require('../browser');
const { setTimeout: delay } = require('node:timers/promises');

function validatePublicUrl(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { throw new Error('A valid public web URL is required.'); }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      /(^|\.)(localhost|local|internal|test)$/.test(host) || net.isIP(host))
    throw new Error('Cloud browser jobs can open public HTTP or HTTPS pages only.');
  return url.href;
}

async function runSteps(steps, options = {}) {
  if (!Array.isArray(steps) || !steps.length || steps.length > 8) throw new Error('Invalid step count.');
  const workspace = options.workspace ? workspacePath(options.workspace, options.workspaceRoot) : null;
  const root = workspace || await fs.mkdtemp(path.join(os.tmpdir(), 'scold-cloud-'));
  if (workspace) await fs.mkdir(root, { recursive: true });
  const browser = new BrowserController({ userDataPath: root, background: true, executable: options.executable });
  const results = [];
  try {
    for (const step of steps) {
      let result;
      if (step.type === 'history') {
        const history = workspace ? await readWorkspaceHistory(root) : [];
        const notes = workspace ? await readWorkspaceNotes(root) : [];
        result = { title: 'Workspace history', text: JSON.stringify({ history, notes }).slice(0, 6000) };
      }
      else if (step.type === 'note') {
        if (!workspace || !String(step.text || '').trim() || String(step.text).length > 2000) throw Error('A workspace note needs up to 2000 characters.');
        const notes = await readWorkspaceNotes(root);
        notes.push({ text: String(step.text), at: new Date().toISOString() });
        await fs.writeFile(path.join(root, 'notes.json'), JSON.stringify(notes.slice(-100), null, 2));
        result = { title: 'Workspace note', text: 'Note saved.' };
      }
      else if (step.type === 'navigate') result = await browser.navigate(validatePublicUrl(step.url));
      else if (step.type === 'search') result = await browser.search(step.query);
      else if (step.type === 'read') result = await browser.readPage();
      else if (step.type === 'click') {
        const target = await browser.inspectClick({ text: step.text });
        if (!target.href || target.requiresApproval) throw new Error('Only ordinary links can be followed.');
        result = await browser.click({ text: step.text, expectedLabel: target.label, expectedHref: target.href });
      } else throw new Error('Unsupported browser step.');
      results.push({ type: step.type, title: result.title || '', url: result.url || '', text: String(result.text || '').slice(0, 6000) });
    }
    return JSON.stringify(results).slice(0, 28000);
  } finally {
    try { await browser.connection?.send('Browser.close'); } catch {}
    browser.connection?.close();
    if (browser.process?.exitCode === null) browser.process.kill();
    if (!workspace && path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('scold-cloud-')) {
      await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    }
  }
}
function workspacePath(name, base = process.env.SCOLD_WORKSPACE_DIR || path.join(os.homedir(), '.scold-cloud', 'workspaces')) {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(String(name))) throw Error('Invalid workspace name.');
  return path.join(base, name);
}
async function readWorkspaceHistory(root) {
  try { const data = JSON.parse(await fs.readFile(path.join(root, 'history.json'), 'utf8')); return Array.isArray(data) ? data.slice(-50) : []; }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
async function readWorkspaceNotes(root) {
  try { const data = JSON.parse(await fs.readFile(path.join(root, 'notes.json'), 'utf8')); return Array.isArray(data) ? data.slice(-100) : []; }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
async function saveWorkspaceResult(name, id, result, base) {
  const root = workspacePath(name, base); await fs.mkdir(root, { recursive: true });
  const history = await readWorkspaceHistory(root);
  history.push({ id, finishedAt: new Date().toISOString(), result: String(result).slice(0, 12000) });
  await fs.writeFile(path.join(root, 'history.json'), JSON.stringify(history.slice(-50), null, 2));
}
async function main() {
  const endpoint = process.env.SCOLD_CLOUD_ENDPOINT, token = process.env.SCOLD_CLOUD_TOKEN;
  if (!endpoint || !token || !process.env.SCOLD_CHROMIUM_PATH) throw new Error('Configure the cloud endpoint, token and Chromium path.');
  if (new URL(endpoint).protocol !== 'https:') throw new Error('The cloud endpoint must use HTTPS.');
  async function post(body) {
    const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, token }), signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('Cloud queue request failed.');
    const value = await response.json();
    if (value.error) throw new Error('Cloud queue rejected the request.');
    return value;
  }
  while (true) {
    try {
      const { job } = await post({ action: 'claim' });
      if (job) {
        let result, error;
        try {
          result = await runSteps(job.steps, { executable: process.env.SCOLD_CHROMIUM_PATH, workspace: job.workspace });
          if (job.workspace) await saveWorkspaceResult(job.workspace, job.id, result);
        }
        catch (e) { error = String(e.message || 'Browser task failed.').slice(0, 500); }
        await post({ action: 'finish', id: job.id, result, error });
      }
    } catch (error) { console.error(error.message); }
    await delay(10000);
  }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { runSteps, validatePublicUrl, workspacePath, readWorkspaceHistory, readWorkspaceNotes, saveWorkspaceResult };
