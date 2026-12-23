'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAgentPlan, describeAgentStep } = require('../agent-tools');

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
