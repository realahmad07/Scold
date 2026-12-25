'use strict';
// Opt-in live benchmark. Uses saved credentials inside Electron and synthetic data only.
const { app, safeStorage, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const http = require('node:http');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const phase = args.find(x => x.startsWith('--phase='))?.split('=')[1];
const ref = args.find(x => x.startsWith('--ref='))?.slice(6) || '13300cb';
const only = args.find(x => x.startsWith('--case='))?.slice(7);
const onlyArm = args.find(x => x.startsWith('--arm='))?.slice(6);
const pace = Math.min(60000, Math.max(1200, Number(args.find(x => x.startsWith('--pace='))?.slice(7)) || 10000));
const controlled = args.includes('--controlled');
let fixtureServer, fixtureBrowser, fixtureUrl;
const label = (args.find(x => x.startsWith('--label='))?.slice(8) || phase || 'invalid').replace(/[^a-z0-9-]/gi, '');
const runs = Math.min(5, Math.max(1, Number(args.find(x => x.startsWith('--runs='))?.slice(7)) || 3));
if (!args.includes('--live') || !['before', 'after'].includes(phase)) {
  console.error('Use --live --phase=before|after [--ref=COMMIT] [--runs=3].');
  process.exit(1);
}
app.setName('fluffy-scold');
app.setPath('userData', path.join(app.getPath('appData'), 'fluffy-scold'));
app.disableHardwareAcceleration();
const standardCases = [
  { id: 'chat', prompt: 'Explain why rainbows form in two sentences.', route: 'chat' },
  { id: 'search', prompt: 'Look up the history of the printing press on the web.', route: 'tools', tools: ['browser_search', 'research_sources'] },
  { id: 'song', prompt: 'Play Kia Baat Hai by Karan Aujla on YouTube.', route: 'tools', tool: 'browser_youtube_play' },
  { id: 'document', prompt: 'Create an editable document titled Meeting Notes with three bullets about preparing an agenda.', route: 'tools', tool: 'create_artifact' },
  { id: 'desktop', prompt: 'Use the Windows desktop to click Save in the selected app window.', route: 'desktop' },
  { id: 'visual', prompt: 'Confirm whether the document has been saved.', visual: true },
  { id: 'media-selection', prompt: 'Play Kia Baat Hai by Karan Aujla', media: true }
];
// These prompts are reserved for evaluation and are not used to tune the planner.
const heldoutCases = [
  { id: 'chat', prompt: 'Explain ocean tides in two concise sentences.', route: 'chat' },
  { id: 'search', prompt: 'Search the web for how municipal libraries lend e-books.', route: 'tools', tools: ['browser_search', 'research_sources'], queryPattern: /librar.*e.?books?|e.?books?.*librar/i },
  { id: 'song', prompt: 'Find and play Paper Lantern Parade by Juniper Atlas on YouTube.', route: 'tools', tool: 'browser_youtube_play', titlePattern: /paper lantern parade/i, artistPattern: /juniper atlas/i },
  { id: 'document', prompt: 'Create an editable document titled Weekend Inventory listing three items to check before a trip.', route: 'tools', tool: 'create_artifact', titlePattern: /weekend inventory/i },
  { id: 'desktop', prompt: 'In the selected Windows app, click the second tab.', route: 'desktop' },
  { id: 'visual', prompt: 'Confirm whether the document has been saved.', visual: true, statusWord: 'DRAFT' },
  { id: 'media-selection', prompt: 'Play Northern Lights Waltz by Cedar Vale', media: true, mediaQuery: 'Northern Lights Waltz', candidates: [
    { title: 'Northern Lights Waltz', channel: 'Different Artist' }, { title: 'Northern Lights Waltz', channel: 'Cedar Vale' }
  ], expectedIndex: 1 }
];
// Synthetic planning scenarios. No desktop actions or external browser actions are run.
const stressCases = [
  { id: 'explain', prompt: 'Explain how a bicycle gear ratio affects speed in two sentences.', route: 'chat' },
  { id: 'web', prompt: 'Search the web for public library interlibrary loan policies.', route: 'tools',
    tools: ['browser_search', 'research_sources'], check: a => {
      const queries = Array.isArray(a.queries) ? a.queries : [a.query];
      return queries.some(query => /librar|interlibrary/i.test(String(query || '')));
    } },
  { id: 'presentation', prompt: 'Create a presentation titled Garden Calendar with three slides about seasonal planting.', route: 'tools', tool: 'create_artifact', format: 'pptx', check: a => a.kind === 'presentation' && /garden calendar/i.test(a.title) && a.slides?.length === 3 },
  { id: 'spreadsheet', prompt: 'Create a spreadsheet titled Pantry Count with columns Item and Quantity and three example rows.', route: 'tools', tool: 'create_artifact', format: 'xlsx', check: a => a.kind === 'spreadsheet' && /pantry count/i.test(a.title) && a.rows?.length >= 4 },
  { id: 'document', prompt: 'Create an editable document titled Trip Checklist with three packing items.', route: 'tools', tool: 'create_artifact', format: 'docx', check: a => a.kind === 'document' && /trip checklist/i.test(a.title) && !!a.body },
  { id: 'app', prompt: 'Open Notepad on Windows.', route: 'tools', tool: 'open_app', check: a => /notepad/i.test(a.name) },
  { id: 'clipboard', prompt: 'Read the clipboard and summarize its contents.', route: 'tools', tool: 'read_clipboard' },
  { id: 'desktop', prompt: 'In the selected Windows app, click the second tab.', route: 'desktop' },
  { id: 'recovery', prompt: 'Find the New York Public Library hours and report them.', route: 'tools', tools: ['browser_search', 'research_sources'], recovery: true,
    observations: ['The first search returned no useful results. Try a more specific query.'],
    check: a => [a.query, ...(Array.isArray(a.queries) ? a.queries : [])].some(query => /new york public library|\bnypl\b/i.test(String(query || ''))) },
  { id: 'navigation', prompt: 'Open https://example.org in the managed browser.', route: 'tools', tool: 'browser_navigate', check: a => /^https:\/\/example\.org\/?/i.test(a.url) },
  { id: 'visual', prompt: 'Confirm whether the document has been saved.', visual: true, statusWord: 'DRAFT' }
];
const suite = args.includes('--suite=stress') ? 'stress' : args.includes('--suite=heldout') ? 'heldout' : 'standard';
const cases = suite === 'stress' ? stressCases : suite === 'heldout' ? heldoutCases : standardCases;
function modulesAt(revision, handlers, counter) {
  const cache = new Map();
  const local = new Set(['planner.js', 'decision-models.js', 'model-client.js', 'media-selection.js']);
  function load(name) {
    if (cache.has(name)) return cache.get(name).exports;
    const filename = path.join(root, name);
    const source = revision ? execFileSync('git', ['show', revision + ':' + name], { cwd: root, encoding: 'utf8' }) : fs.readFileSync(filename, 'utf8');
    const mod = new Module(filename, module);
    mod.filename = filename; mod.paths = Module._nodeModulePaths(root); cache.set(name, mod);
    const original = mod.require.bind(mod);
    mod.require = spec => {
      if (name === 'planner.js' && spec === 'electron') return { ipcMain: {
        handle: (key, fn) => handlers.set(key, fn), on: (key, fn) => handlers.set(key, fn)
      } };
      if (name === 'model-client.js' && spec === 'electron') {
        const electron = original(spec);
        return { ...electron, net: { fetch: (...args) => { counter.http++; return electron.net.fetch(...args); } } };
      }
      const dependency = spec.startsWith('./') ? spec.slice(2).replace(/\.js$/, '') + '.js' : '';
      return local.has(dependency) ? load(dependency) : original(spec);
    };
    mod._compile(source, filename);
    if (name === 'model-client.js') {
      const request = mod.exports.requestModel;
      mod.exports = { ...mod.exports, requestModel: (...args) => { counter.calls++; return request(...args); } };
    }
    return mod.exports;
  }
  return load;
}
function screenshot(word = 'SAVED') {
  // A synthetic status panel, drawn in memory. No desktop capture occurs.
  const width = 480, height = 160, pixels = Buffer.alloc(width * height * 4, 255);
  const glyphs = { S: '0111110000111000001111100', A: '0111010001111111000110001', V: '1000110001100010101000100', E: '1111110000111101000011111', D: '1111010001100011000111110', R: '1111010001111101010010010', F: '1111110000111101000010000', T: '1111100100001000010000100' };
  const scale = 8;
  for (const [i, ch] of [...word].entries()) {
    const glyph = glyphs[ch];
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) if (glyph[y * 5 + x] === '1') {
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const p = ((40 + y * scale + dy) * width + 100 + i * 56 + x * scale + dx) * 4;
        pixels[p] = 30; pixels[p + 1] = 30; pixels[p + 2] = 30;
      }
    }
  }
  return nativeImage.createFromBitmap(pixels, { width, height }).toDataURL();
}
function percentile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * q, lower = Math.floor(position);
  return Math.round(sorted[lower] + (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower));
}
function summarize(results) {
  const groups = {};
  for (const row of results) (groups[row.arm + '/' + row.task] ||= []).push(row);
  return Object.fromEntries(Object.entries(groups).map(([name, rows]) => [name, {
    samples: rows.length, correct: rows.filter(x => x.correct).length,
    errors: rows.filter(x => x.error).length, timeouts: rows.filter(x => x.error === 'timeout').length,
    medianMs: percentile(rows.map(x => x.elapsedMs), .5), p95Ms: percentile(rows.map(x => x.elapsedMs), .95),
    logicalCalls: rows.reduce((n, x) => n + x.calls, 0), httpRequests: rows.reduce((n, x) => n + x.httpRequests, 0)
  }]));
}
function correctPlan(plan, item) {
  if (plan.route !== item.route || (item.route !== 'tools' && plan.steps?.length)) return false;
  if (!item.tool) return typeof plan.reply === 'string' && !!plan.reply.trim();
  const acceptedTools = item.tools || (item.tool ? [item.tool] : []);
  const step = plan.steps?.find(s => acceptedTools.includes(s.tool)), a = step?.args;
  if (!a || typeof a !== 'object') return false;
  if (item.check) return item.check(a);
  if (item.id === 'search') return (item.queryPattern || /printing\s+press/i).test(a.query || (Array.isArray(a.queries) ? a.queries.join(' ') : ''));
  if (item.id === 'song') return (item.titlePattern || /(?:kia|kya|kiya)\s+baat\s+(?:hai|aa)/i).test(a.query || '') && (item.artistPattern || /aujla/i).test(a.query || '');
  if (item.id === 'document') return a.kind === 'document' && (item.titlePattern || /meeting notes/i).test(a.title || '') && typeof a.body === 'string' && !!a.body.trim();
  return true;
}
async function startControlledBrowser() {
  const { BrowserController } = require('../browser');
  fixtureServer = http.createServer((req, res) => {
    const query = new URL(req.url, 'http://127.0.0.1').searchParams.get('q') || '';
    const escaped = query.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>Controlled search results</title><h1>Controlled result</h1><p>' + escaped + '</p>');
  });
  await new Promise(resolve => fixtureServer.listen(0, '127.0.0.1', resolve));
  fixtureUrl = 'http://127.0.0.1:' + fixtureServer.address().port + '/';
  fixtureBrowser = new BrowserController({
    userDataPath: path.join(root, 'work', 'controlled-browser-' + process.pid),
    spawnImpl: (exe, argv, options) => spawn(exe, ['--headless=new', ...argv], { ...options, windowsHide: true })
  });
  await fixtureBrowser.navigate(fixtureUrl, 'chrome');
}
async function stopControlledBrowser() {
  if (fixtureBrowser) {
    try { await fixtureBrowser.connection?.send('Browser.close'); } catch {}
    fixtureBrowser.connection?.close();
    if (fixtureBrowser.process?.exitCode === null) fixtureBrowser.process.kill();
  }
  fixtureServer?.close();
}
async function run() {
  const data = app.getPath('userData');
  let saved = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'));
  const baselineProvider = args.find(x => x.startsWith('--baseline-provider='))?.slice(20);
  const baselineModel = args.find(x => x.startsWith('--baseline-model='))?.slice(17);
  if (baselineProvider) {
    const preset = require('../model-client').presets[baselineProvider];
    if (!preset || !baselineModel) throw new Error('A valid baseline provider and model are required.');
    saved = { ...saved, provider: baselineProvider, model: baselineModel, apiBase: preset.base, apiMode: preset.mode };
  }
  const keys = {};
  for (const provider of new Set([saved.provider, 'groq'])) {
    if (provider === 'local') { keys[provider] = ''; continue; }
    const file = path.join(data, 'provider-' + provider + '.bin');
    if (fs.existsSync(file)) keys[provider] = (await safeStorage.decryptStringAsync(fs.readFileSync(file))).result;
  }
  const groq = { provider: 'groq', model: 'qwen/qwen3.8-27b', apiBase: 'https://api.groq.com/openai/v1', apiMode: 'chat-completions', roleModels: {} };
  const allArms = phase === 'before' ? [{ name: 'original', settings: saved, ref }, { name: 'groq-original', settings: groq, ref }]
    : [{ name: 'groq-optimized', settings: groq, ref: null }];
  const arms = onlyArm ? allArms.filter(arm => arm.name === onlyArm) : allArms;
  if (!arms.length) throw new Error('Unknown benchmark arm.');
  const image = screenshot(suite === 'standard' ? 'SAVED' : 'DRAFT');
  for (const arm of arms) {
    arm.handlers = new Map(); arm.counter = { calls: 0, http: 0 };
    arm.load = modulesAt(arm.ref, arm.handlers, arm.counter);
    arm.load('planner.js').registerPlanner({ readSettings: () => arm.settings, modelKey: async () => keys[arm.settings.provider] });
  }
  if (controlled) await startControlledBrowser();
  const results = [], skipped = new Set(), busyCounts = new Map();
  const dir = path.join(root, 'work'); fs.mkdirSync(dir, { recursive: true });
  const output = path.join(dir, 'groq-benchmark-' + label + '.json');
  const save = () => fs.writeFileSync(output, JSON.stringify({ phase, ref, runs, suite,
    scope: 'Synthetic live decisions and in-memory document exports' + (controlled ? ', with local headless browser navigation' : '') +
      '. No desktop actions or private screenshots. HTTP attempts include retries. Timeouts included in latency.',
    results, summary: summarize(results) }, null, 2));
  for (let n = 0; n < runs; n++) for (const item of (only ? cases.filter(x => x.id === only) : cases)) for (const arm of (n % 2 ? [...arms].reverse() : arms)) {
    if (skipped.has(arm.name)) continue;
    // Explicit app-open and selected-desktop routes are local and do not spend
    // provider quota, so keep them out of the rate-limit pacing interval.
    if (arm.settings.provider === 'groq' && item.id !== 'app' && item.route !== 'desktop') {
      await new Promise(resolve => setTimeout(resolve, pace));
    }
    if (keys[arm.settings.provider] === undefined) {
      results.push({ arm: arm.name, task: item.id, error: 'missing-key', calls: 0, elapsedMs: 0, correct: false });
      skipped.add(arm.name); save(); continue;
    }
    arm.counter.calls = 0; arm.counter.http = 0;
    const start = performance.now(), controller = new AbortController(), taskId = 'bench-' + item.id + '-' + n;
    let timer;
    let correct = false, error, status, executionMs, diagnostics, safeErrorDetail;
    try {
      await Promise.race([(async () => {
      const key = keys[arm.settings.provider];
      if (item.visual) {
        const result = await arm.load('decision-models.js').verifyVisualOutcome(arm.settings, key, image, item.prompt, [], controller.signal);
        correct = item.statusWord ? result.complete === false && /draft/i.test(result.evidence) : result.complete === true && /sav/i.test(result.evidence);
        if (args.includes('--diagnostics')) diagnostics = { complete: result.complete, evidence: result.evidence };
      } else if (item.media) {
        const client = arm.load('model-client.js');
        const result = await arm.load('media-selection.js').selectMediaResult(item.prompt, item.mediaQuery || 'Kia Baat Hai', item.candidates || [
          { title: 'Kya Baat Aa', channel: 'Karan Aujla' }, { title: 'Kia Baat Hai', channel: 'Another artist' }
        ], (instructions, input) => client.requestModel(arm.settings, key, instructions, [{ role: 'user', content: input }], null, controller.signal,
          { responseFormat: 'json', ...(phase === 'after' ? { reasoningEffort: 'none', deadlineMs: 12000 } : {}) }));
        correct = result.index === (item.expectedIndex ?? 0);
      } else {
        const response = await arm.handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, {
          taskId, prompt: item.prompt, history: [], observations: item.observations || [], recovery: !!item.recovery,
          selectedDesktopTarget: item.route === 'desktop' ? 'selected Windows app' : '', workMethod: 'tools', taskMode: 'plan'
        });
        const plan = JSON.parse(String(response.output).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
        correct = correctPlan(plan, item);
        if (!correct && args.includes('--diagnostics')) {
          const firstArgs = plan.steps?.[0]?.args || {};
          diagnostics = { route: plan.route, reply: String(plan.reply || '').slice(0, 300),
            tools: (plan.steps || []).map(step => step.tool).slice(0, 5),
            firstToolArgs: plan.steps?.[0]?.args ? JSON.stringify(firstArgs).slice(0, 600) : null,
            artifactKind: firstArgs.kind || null, artifactTitle: firstArgs.title || null,
            slideCount: Array.isArray(firstArgs.slides) ? firstArgs.slides.length : null,
            slideTitles: Array.isArray(firstArgs.slides) ? firstArgs.slides.map(slide => String(slide.title || '').slice(0, 80)) : null };
        }
        if (controlled && correct && item.id === 'web') {
          const startExecution = performance.now();
          const search = plan.steps.find(s => (item.tools || [item.tool]).includes(s.tool)).args;
          const query = search.query || search.queries.join(' ');
          const page = await fixtureBrowser.navigate(fixtureUrl + '?q=' + encodeURIComponent(query));
          correct = page.title === 'Controlled search results' && String(page.text || '').includes(query);
          executionMs = Math.round(performance.now() - startExecution);
        }
        if (correct && (item.id === 'document' || item.format)) {
          const startExecution = performance.now();
          const { normalizeArtifact, renderArtifact } = require('../artifacts');
          const bytes = await renderArtifact(normalizeArtifact(plan.steps.find(s => s.tool === item.tool).args), item.format || 'docx');
          correct = bytes.length > 0;
          executionMs = Math.round(performance.now() - startExecution);
        }
      }
      })(), new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          arm.handlers.get('fluffy:agent:cancel')?.({ sender: { id: 1 } }, taskId);
          reject(new Error('Benchmark timeout.'));
        }, 20000);
      })]);
      busyCounts.set(arm.name, 0);
    } catch (e) {
      const message = String(e.message || '');
      safeErrorDetail = message
        .replace(/gsk_[A-Za-z0-9_-]{12,}/g, '[redacted]')
        .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
        .replace(keys[arm.settings.provider] || '\u0000', '[redacted]')
        .slice(0, 300);
      status = Number(message.match(/HTTP (\d+)/)?.[1]) || undefined;
      if (args.includes('--diagnostics') && status === 429) {
        diagnostics = { limit: /tokens per day|\bTPD\b|daily/i.test(message) ? 'daily'
          : /tokens per minute|\bTPM\b/i.test(message) ? 'tokens-per-minute'
          : /requests per minute|\bRPM\b/i.test(message) ? 'requests-per-minute' : 'rate-or-quota',
          limitValue: Number(message.match(/\bLimit\s+(\d+)/i)?.[1]) || null,
          used: Number(message.match(/\bUsed\s+(\d+)/i)?.[1]) || null,
          requested: Number(message.match(/\bRequested\s+(\d+)/i)?.[1]) || null,
          retrySeconds: Number(message.match(/try again in ([\d.]+)s/i)?.[1]) || null };
      }
      if (args.includes('--diagnostics') && status === 400) {
        diagnostics = { category: /json|validat/i.test(message) ? 'json-generation'
          : /token/i.test(message) ? 'token-setting' : 'bad-request' };
      }
      error = controller.signal.aborted || /timed? ?out|cancel|did not respond/i.test(message) ? 'timeout'
        : /401|403|API key|authentication/i.test(message) ? 'authentication'
          : /429|quota|capacity|503/i.test(message) ? 'provider-busy' : 'request-failed';
      if (error === 'authentication') skipped.add(arm.name);
      if (error === 'provider-busy') {
        const count = (busyCounts.get(arm.name) || 0) + 1; busyCounts.set(arm.name, count);
        if (count >= 3) skipped.add(arm.name);
      }
    } finally { clearTimeout(timer); }
    results.push({ arm: arm.name, task: item.id, run: n + 1, elapsedMs: Math.round(performance.now() - start), calls: arm.counter.calls,
      httpRequests: arm.counter.http, correct, ...(executionMs != null ? { executionMs } : {}), ...(error ? { error, status } : {}),
      ...(safeErrorDetail ? { safeErrorDetail } : {}),
      ...(diagnostics ? { diagnostics } : {}) });
    save();
    console.log(arm.name + ' ' + item.id + ' ' + (error || (correct ? 'correct' : 'incorrect')));
  }
  console.log('Report: ' + output);
}
app.whenReady().then(run).finally(stopControlledBrowser).then(() => app.exit(0)).catch(error => {
  console.error('Benchmark setup failed.', error?.name || 'Error', error?.code || ''); app.exit(1);
});
