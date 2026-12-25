'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validatePlan } = require('../plan-validation');

function deck(slides) {
  return JSON.stringify({ route: 'tools', reply: 'Creating the deck.', continue: false,
    steps: [{ tool: 'create_artifact', args: { kind: 'presentation', title: 'Garden', slides } }] });
}
const slide = (title, bullet) => ({ title, bullets: [bullet] });

test('explicit slide counts and placeholder content are checked before execution', () => {
  const prompt = 'Create a presentation titled Garden with three slides.';
  const slides = [slide('Overview', 'Gardens support local wildlife.'), slide('Water', 'Water early in the day.'),
    slide('Soil', 'Add compost to improve soil structure.')];
  assert.equal(validatePlan(deck(slides), prompt).steps[0].args.slides.length, 3);
  assert.throws(() => validatePlan(deck(slides.slice(0, 2)), prompt), /exactly 3 slides/);
  const placeholders = [slides[0], slide('Water', 'Add the main ideas for Garden here.'), slides[2]];
  assert.throws(() => validatePlan(deck(placeholders), prompt), /substantive content/);
  assert.throws(() => validatePlan(deck([slide('Garden', 'Overview'), { title: 'Slide 2', bullets: [] }, slides[2]]), prompt), /descriptive slide titles/);
  assert.doesNotThrow(() => validatePlan(deck(placeholders), 'Create a template presentation with three slides.'));
  assert.doesNotThrow(() => validatePlan(deck(slides), 'Add a slide to the existing presentation.'));
});

test('title-only decks reject unsupported precise details without supplied context', () => {
  const prompt = 'Create a presentation titled Garden with three slides.';
  const result = deck([slide('Garden', 'Consider the purpose of the garden.'),
    slide('Planning', 'Identify suitable plants for the site.'), slide('Visiting', 'Open daily from 9am to 5pm.')]);
  assert.throws(() => validatePlan(result, prompt), /unsupported hours/);
  assert.doesNotThrow(() => validatePlan(result, prompt, true));
});
