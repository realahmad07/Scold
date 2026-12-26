(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldDecisionGuard = api;
})(globalThis, function () {
'use strict';
// Local checks on desktop decisions. None of these call a model or run an action.
const clean = value => String(value || '').toLowerCase().replace(/[\s.,!?:;"'“”‘’]+/g, ' ').trim();
const shows = (elements, text) => (Array.isArray(elements) ? elements : []).some(item => clean(item?.name).includes(text));

// Compares what the model said should appear with the labels seen afterwards.
// Text that was already there proves nothing, so it gives no answer.
function checkExpectation(expected, before, after) {
  const text = clean(expected).slice(0, 80);
  if (text.length < 3 || !Array.isArray(after) || !after.length || shows(before, text)) return null;
  return shows(after, text) ? 'met' : 'missing';
}
// True when this action already ran at least twice on the same-looking screen,
// even if other screens came in between (open, close, open, close).
function isLoop(history, signature, action, difference, threshold) {
  return (Array.isArray(history) ? history : []).filter(step => {
    if (step.action !== action) return false;
    const change = difference(step.signature, signature);
    return change != null && change < threshold;
  }).length >= 2;
}
return { checkExpectation, isLoop };
});
