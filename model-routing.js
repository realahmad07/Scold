'use strict';
const { roleSettings } = require('./decision-models');
function isComplexTask(prompt, payload = {}) {
  return payload.recovery === true || (Array.isArray(payload.observations) &&
    payload.observations.some(x => /failed|unverified|independent check/i.test(String(x)))) ||
    /\b(compare|reconcile|research|analy[sz]e|multi.step|then|across)\b/i.test(String(prompt));
}
function planningSettings(settings, prompt, payload = {}) {
  return isComplexTask(prompt, payload) ? roleSettings(settings, 'deep') : settings;
}
module.exports = { planningSettings, isComplexTask };
