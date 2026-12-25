'use strict';
// Recorded workflows contain operations and parameter names, never field values.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldWorkflow = api;
})(globalThis, function () {
  function validateWorkflow(steps) {
    if (!Array.isArray(steps) || !steps.length || steps.length > 40) throw Error('Use 1 to 40 workflow steps.');
    return steps.map(step => {
      if (!step || !['navigate', 'click', 'type'].includes(step.type)) throw Error('Unsupported workflow step.');
      if (step.type === 'navigate') {
        let url;
        try { url = new URL(step.url); } catch { throw Error('Invalid workflow address.'); }
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Use a web address.');
        url.search = ''; url.hash = '';
        return { type: 'navigate', url: url.href };
      }
      const selector = String(step.selector || '').slice(0, 300);
      const label = String(step.label || step.text || '').trim().slice(0, 120);
      if (step.type === 'click') {
        if (!label) throw Error('A click needs a visible label.');
        return { type: 'click', text: label, ...(selector ? { selector } : {}) };
      }
      const parameter = String(step.parameter || '').trim();
      if (!selector || !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(parameter)) throw Error('A field needs a selector and parameter name.');
      return { type: 'type', selector, parameter, label: label || parameter };
    });
  }
  function recordedWorkflow(events) {
    const names = new Map();
    return validateWorkflow(events.map(event => {
      if (event.type !== 'field') return event;
      const selector = String(event.selector || '');
      if (!names.has(selector)) names.set(selector, 'field_' + (names.size + 1));
      return { type: 'type', selector, parameter: names.get(selector), label: event.label };
    }));
  }
  function parameters(steps) {
    return [...new Map(validateWorkflow(steps).filter(s => s.type === 'type').map(s => [s.parameter, s.label])).entries()]
      .map(([name, label]) => ({ name, label }));
  }
  function resolveStep(step, values) {
    if (step.type !== 'type') return { ...step };
    const value = values?.[step.parameter];
    if (typeof value !== 'string' || !value || value.length > 4000) throw Error('Provide a value for ' + step.parameter + '.');
    return { type: 'type', selector: step.selector, text: value, replace: true };
  }
  return { validateWorkflow, recordedWorkflow, parameters, resolveStep };
});
