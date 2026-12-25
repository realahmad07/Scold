'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const planner = fs.readFileSync(path.join(__dirname, '..', 'planner.js'), 'utf8');
const agentTools = fs.readFileSync(path.join(__dirname, '..', 'agent-tools.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('every user prompt enters the model-led task runner without local keyword routing', () => {
  const send = app.match(/async function sendTask\(text(?:, voicePlan = null)?(?:, resumeCheckpoint = null)?\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(send, /runAgentTask\(text, history, answer, mode/);
  assert.doesNotMatch(send, /ScoldTaskRouting|classifyTaskIntent|routeTask\(/);
  assert.doesNotMatch(html, /task-routing\.js/);
  assert.doesNotMatch(agentTools, /GREETINGS|DESKTOP_INTENT|BROWSER_INTENT/);
});

test('planner receives work method as guidance and decides the route with the model', () => {
  assert.match(planner, /"route":"chat\|tools\|desktop"/);
  assert.match(planner, /Do not classify by keywords or rigid phrase lists/);
  assert.match(planner, /preference, not a restriction/);
  assert.match(planner, /honour an explicit request for direct Windows control/i);
  assert.match(planner, /workMethod/);
});

test('desktop route obtains a selected target before starting the screen agent', () => {
  const startDesktop = app.match(/async function startDesktopRoute\([\s\S]*?\n\}/)?.[0] || '';
  assert.match(startDesktop, /await refreshWindows\(\)/);
  assert.match(startDesktop, /if \(!select\.value\)/);
  assert.match(startDesktop, /Start desktop task/);
  assert.match(startDesktop, /analyzeScreenTask\(text/);
});

test('only distinct configured models trigger extra decision passes', () => {
  const { hasSeparateModel } = require('../decision-models');
  const settings = { provider: 'gemini', roleModels: { gemini: { fast: 'gemini-3.8-flash', vision: 'other' } } };
  assert.equal(hasSeparateModel(settings, 'fast'), false);
  assert.equal(hasSeparateModel(settings, 'vision'), true);
});

test('clear media matches skip the model only for an unambiguous requested version', async () => {
  const { selectMediaResult } = require('../media-selection');
  const candidates = [{ title: 'Kya Baat Aa Official Video', channel: 'Karan Aujla' }];
  const query = 'Kya Baat Aa';
  let calls = 0;
  const ask = async () => { calls++; return '{"index":-1,"confidence":"low","searchQuery":""}'; };
  assert.equal((await selectMediaResult('Play Kya Baat Aa', query, candidates, ask)).index, 0);
  assert.equal(calls, 0);
  await selectMediaResult('Play Kya Baat Aa live', query, candidates, ask);
  await selectMediaResult('Play Kya Baat Aa', query, [...candidates, ...candidates], ask);
  assert.equal(calls, 2);
});
