'use strict';
// Scripted model outputs exercise local routing and validation without a live API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { validatePlan } = require('../plan-validation');
const { normalizeArtifact, renderArtifact } = require('../artifacts');
const { verifyVisualOutcome } = require('../decision-models');
const { selectMediaResult } = require('../media-selection');

function makePlanner() {
  const handlers = new Map(), file = path.resolve(__dirname, '..', 'planner.js');
  const mod = new Module(file, module);
  mod.filename = file; mod.paths = Module._nodeModulePaths(path.dirname(file));
  const original = mod.require.bind(mod);
  mod.require = name => name === 'electron' ? { ipcMain: {
    on: (key, fn) => handlers.set(key, fn), handle: (key, fn) => handlers.set(key, fn)
  } } : original(name);
  mod._compile(fs.readFileSync(file, 'utf8'), file);
  mod.exports.registerPlanner({ readSettings: () => ({ provider: 'groq' }), modelKey: async () => 'test' });
  return handlers.get('fluffy:agent:plan');
}

test('new scripted workflows pass through planning and validate tool arguments', async () => {
  const plan = makePlanner(), original = global.fetch;
  const fixtures = [
    ['Explain why leaves change color.', { route: 'chat', reply: 'Chlorophyll breaks down.', steps: [] }],
    ['Find the opening hours of a museum online.', { route: 'tools', reply: 'Search', steps: [{ tool: 'browser_search', args: { query: 'museum opening hours', site: 'web' } }] }],
    ['Open the notes application.', { route: 'tools', reply: 'Open notes', steps: [{ tool: 'open_app', args: { name: 'Notepad' } }] }],
    ['Click the third tab in the selected app.', { route: 'desktop', reply: 'Inspect the app', steps: [] }],
    ['Create a document titled Packing List.', { route: 'tools', reply: 'Create a document', steps: [{ tool: 'create_artifact', args: { kind: 'document', title: 'Packing List', body: 'Passport\nCharger\nWater' } }] }]
  ];
  let response;
  global.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(response) } }] }) });
  try {
    for (const [prompt, fixture] of fixtures) {
      response = fixture;
      const result = await plan({ sender: { id: 1 } }, { prompt });
      const parsed = validatePlan(result.output);
      assert.equal(parsed.route, fixture.route);
      if (parsed.steps[0]?.tool === 'create_artifact') {
        const bytes = await renderArtifact(normalizeArtifact(parsed.steps[0].args), 'docx');
        assert.equal(bytes.subarray(0, 2).toString(), 'PK');
      }
    }
  } finally { global.fetch = original; }
});

test('scripted visual and media outcomes preserve uncertainty and candidate identity', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: {
    content: '{"complete":false,"evidence":"The dialog still shows unsaved changes."}'
  } }] }) });
  try {
    const result = await verifyVisualOutcome({ provider: 'groq' }, 'test', 'data:image/png;base64,AAAA', 'Confirm save', []);
    assert.equal(result.complete, false);
    const media = await selectMediaResult('Play Morning Harbor by North Ensemble', 'Morning Harbor',
      [{ title: 'Morning Harbor', channel: 'South Ensemble' }, { title: 'Morning Harbor', channel: 'North Ensemble' }],
      async () => '{"index":0,"confidence":"high","searchQuery":""}');
    assert.equal(media.index, 1);
  } finally { global.fetch = original; }
});

test('visual verification rejects a success flag contradicted by its evidence', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: {
    content: '{"complete":true,"evidence":"The draft has not been saved."}'
  } }] }) });
  try {
    const result = await verifyVisualOutcome({ provider: 'groq' }, 'test', 'data:image/png;base64,AAAA', 'Confirm whether the document has been saved', []);
    assert.equal(result.complete, false);
  } finally { global.fetch = original; }
});

test('a visible draft label does not prove a requested save completed', async () => {
  const original = global.fetch;
  const response = evidence => ({ ok: true, json: async () => ({ choices: [{ message: {
    content: JSON.stringify({ complete: true, evidence })
  } }] }) });
  try {
    global.fetch = async () => response("The word 'DRAFT' is visible and indicates the document's save status.");
    const result = await verifyVisualOutcome({ provider: 'groq' }, 'test', 'data:image/png;base64,AAAA',
      'Confirm whether the document has been saved', []);
    assert.equal(result.complete, false);

    global.fetch = async () => response('The draft document has been saved successfully.');
    const saved = await verifyVisualOutcome({ provider: 'groq' }, 'test', 'data:image/png;base64,AAAA',
      'Confirm whether the document has been saved', []);
    assert.equal(saved.complete, true);

    global.fetch = async () => response('The document has likely been saved as a draft.');
    const hedged = await verifyVisualOutcome({ provider: 'groq' }, 'test', 'data:image/png;base64,AAAA',
      'Confirm whether the document has been saved', []);
    assert.equal(hedged.complete, false);
  } finally { global.fetch = original; }
});
