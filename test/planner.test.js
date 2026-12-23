'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAgentPlan, describeAgentStep, summarizeBrowserResult } = require('../agent-tools');

test('long-running task rounds are capped per resume session', () => {
  const { MAX_TASK_ROUNDS } = require('../agent-tools');
  assert.equal(MAX_TASK_ROUNDS, 24);
});

test('accepts a browser automation plan', () => {
  const plan = parseAgentPlan(JSON.stringify({
    reply: 'I will find the requested video.',
    steps: [{tool:'browser_youtube_play',args:{query:'Karan Aujla Kya Baat Aa'}}],
    continue: false
  }));
  assert.equal(plan.steps[0].tool, 'browser_youtube_play');
  assert.match(describeAgentStep(plan.steps[0]), /Karan Aujla/);
});

test('accepts a browser search planning step', () => {
  const plan = parseAgentPlan(JSON.stringify({
    reply: 'I will search.',
    steps: [{tool:'browser_search',args:{query:'React docs'}}],
    continue: true
  }));
  assert.equal(plan.steps[0].tool, 'browser_search');
});

test('accepts a managed browser start step', () => {
  const plan = parseAgentPlan(JSON.stringify({
    reply: 'Opening the managed browser.',
    steps: [{tool:'browser_start',args:{browser:'edge'}}],
    continue: false
  }));
  assert.equal(plan.steps[0].tool, 'browser_start');
  assert.match(describeAgentStep(plan.steps[0]), /edge/i);
});

test('rejects unknown tools and oversized plans', () => {
  assert.throws(() => parseAgentPlan(JSON.stringify({steps:[{tool:'run_shell',args:{command:'whoami'}}]})), /unusable plan/);
  const steps = Array.from({length:6}, () => ({tool:'browser_read_page',args:{}}));
  assert.throws(() => parseAgentPlan(JSON.stringify({steps})), /unusable plan/);
});

test('rejects malformed action arguments', () => {
  assert.throws(() => parseAgentPlan(JSON.stringify({steps:[{tool:'browser_click',args:null}]})), /unusable plan/);
});

test('browser result summaries report verified playback honestly', () => {
  const verified = summarizeBrowserResult('browser_youtube_play', {
    found: true, title: 'Kya Baat Aa', channel: 'Karan Aujla',
    playback: { verified: true }
  });
  assert.match(verified, /verified/i);
  const unverified = summarizeBrowserResult('browser_youtube_play', {
    found: true, title: 'Kya Baat Aa', playback: { verified: false }
  });
  assert.match(unverified, /could not be verified/i);
});

test('browser result summaries do not claim an unmatched song was played', () => {
  const summary = summarizeBrowserResult('browser_youtube_play', {
    found: false, candidates: [{title:'Possible video',channel:'Artist'}]
  });
  assert.match(summary, /No confident YouTube match/i);
  assert.match(summary, /Possible video/i);
});

test('browser result summaries tolerate malformed YouTube candidate data', () => {
  assert.doesNotThrow(() => summarizeBrowserResult('browser_youtube_play', { found: false, candidates: { title: 'Unexpected object' } }));
  assert.doesNotThrow(() => summarizeBrowserResult('browser_youtube_play', { found: false, candidates: [null, 'unexpected item'] }));
  assert.match(summarizeBrowserResult('browser_youtube_play', { found: false, candidates: { title: 'Unexpected object' } }), /No confident YouTube match/);
});


test('model decision selects a natural chat response without tool steps', () => {
  const plan = parseAgentPlan(JSON.stringify({
    route: 'chat', reply: 'Hello! What would you like to work on?', steps: [], continue: false
  }));
  assert.equal(plan.route, 'chat');
  assert.equal(plan.steps.length, 0);
});

test('model decision can select Windows desktop control for native app interaction', () => {
  const plan = parseAgentPlan(JSON.stringify({
    route: 'desktop', reply: 'I will inspect the current Windows display.', steps: [], continue: false
  }));
  assert.equal(plan.route, 'desktop');
});

test('model decision can use tools regardless of preferred work method', () => {
  const plan = parseAgentPlan(JSON.stringify({
    route: 'tools', reply: 'I will use the browser tool.', steps: [
      {tool:'browser_youtube_play',args:{query:'Karan Aujla Straight Up'}}
    ], continue: false
  }));
  assert.equal(plan.route, 'tools');
  assert.equal(plan.steps[0].tool, 'browser_youtube_play');
});

test('legacy plans infer a route without hardcoded user-intent keywords', () => {
  assert.equal(parseAgentPlan(JSON.stringify({reply:'Hello',steps:[],continue:false})).route, 'chat');
  assert.equal(parseAgentPlan(JSON.stringify({reply:'Searching',steps:[{tool:'browser_search',args:{query:'AI agents'}}],continue:false})).route, 'tools');
});

test('rejects inconsistent or unknown model-selected routes', () => {
  assert.throws(() => parseAgentPlan(JSON.stringify({route:'desktop',steps:[{tool:'browser_start',args:{browser:'chrome'}}]})), /inconsistent task decision/i);
  assert.throws(() => parseAgentPlan(JSON.stringify({route:'magic',steps:[]})), /inconsistent task decision/i);
});
