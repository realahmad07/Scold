'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cases, score } = require('../benchmarks/decision-cases');

test('artifact benchmark rejects empty, generic and invented slide details', () => {
  const item = cases().find(c => c.id === 'slides-01');
  const plan = { route: 'tools', steps: [{ tool: 'create_artifact', args: { kind: 'presentation', title: item.values.title,
    slides: ['Overview', 'Planning', 'Next steps'].map(title => ({ title, bullets: ['Consider the needs of the community.'] })) } }] };
  assert.equal(score(item, plan), true);
  plan.steps[0].args.slides[1].bullets = [];
  assert.equal(score(item, plan), false);
  plan.steps[0].args.slides[1].bullets = ['Open daily from 9am to 5pm.'];
  assert.equal(score(item, plan), false);
});
