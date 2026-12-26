(function () {
'use strict';
// Decisions use observed action results, never the planner's claim of success.
const readOnly = new Set(['find_apps','browser_search','browser_navigate','browser_read_page','browser_tabs','browser_scroll','read_folder_file',
  'read_office_document','read_clipboard','parallel_analyze','research_sources','connector_read']);
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  return value;
}
function actionKey(step) {
  const value = JSON.stringify([step?.tool, stable(step?.args || {})]);
  let a = 2166136261, b = 5381;
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ value.charCodeAt(i);
  }
  return value.length + ':' + (a >>> 0).toString(16) + ':' + (b >>> 0).toString(16);
}
// Identify a destination without retaining its name or payload in the ledger.
function resourceKey(step) {
  const a = step?.args || {};
  let target;
  if (['write_folder_file','create_folder_artifact'].includes(step?.tool) && typeof a.name === 'string')
    target = ['folder', a.name.trim().toLowerCase()];
  else if (['edit_office_document','save_office_document'].includes(step?.tool)) target = ['selected-office'];
  else if (step?.tool === 'connector_write' && a.name) target = ['connector', String(a.name).toLowerCase()];
  else if (step?.tool === 'write_clipboard') target = ['clipboard'];
  return target ? actionKey({ tool:'resource', args:{target} }) : '';
}
function isReadOnly(step) {
  return readOnly.has(step?.tool) && (step.tool !== 'browser_tabs' || ['list', 'switch'].includes(step.args?.action));
}
// Moving focus or the cursor is harmless to repeat, even inside one plan.
function isMovementKey(step) {
  return step?.tool === 'browser_press_key' &&
    /^(?:shift\+)?(?:tab|escape|esc|up|down|left|right|home|end)$/i.test(String(step.args?.key || '').replace(/\s+/g, ''));
}
// "Next" or "Load more" can be pressed again once the page visibly responded.
// Controls that needed a sensitive-action review never qualify.
const repeatableTools = new Set(['browser_click', 'browser_press_key']);
function assessPlan(plan, ledger = []) {
  const entries = (Array.isArray(ledger) ? ledger : []).slice(-40);
  const problems = [], seen = new Set();
  if (plan.decision?.confidence === 'low' && (plan.steps || []).some(step => !isReadOnly(step)))
    problems.push('The proposed action has low confidence. Gather evidence or ask for the missing detail first.');
  for (const step of plan.steps || []) {
    if (isMovementKey(step)) continue;
    const key = actionKey(step);
    if (seen.has(key) && !isReadOnly(step)) problems.push('Duplicate action in this plan: ' + step.tool);
    seen.add(key);
    const prior = [...entries].reverse().find(entry => entry.key === key);
    const resource = resourceKey(step);
    if (resource && entries.some(entry => entry.resource === resource && entry.status === 'uncertain'))
      problems.push('A previous write to this destination is uncertain. Inspect the destination before another write.');
    if (!prior) continue;
    if (prior.status === 'uncertain' && !isReadOnly(step))
      problems.push('Outcome of ' + step.tool + ' is uncertain. Inspect the current state before repeating it.');
    else if (prior.status === 'completed' && !isReadOnly(step) && prior.repeatable !== true)
      problems.push('Already completed ' + step.tool + '. Use its recorded result.');
    else if (prior.status === 'failed' && key === prior.key) {
      const failures = entries.filter(entry => entry.key === key && entry.status === 'failed').length;
      if (!(isReadOnly(step) && prior.retryable === true && failures < 2))
        problems.push('This exact ' + step.tool + ' failed. Change the approach or report the blocker.');
    }
  }
  return { accepted: problems.length === 0, problems: problems.slice(0, 5) };
}
function ledgerEntry(step, status, retryable = false, repeatable = false) {
  return { key: actionKey(step).slice(0, 12000), ...(resourceKey(step) ? { resource: resourceKey(step) } : {}), tool: String(step.tool).slice(0, 80),
    ...(status === 'failed' && retryable && isReadOnly(step) ? { retryable: true } : {}),
    ...(status === 'completed' && repeatable && repeatableTools.has(step?.tool) ? { repeatable: true } : {}),
    status: ['completed','failed','uncertain'].includes(status) ? status : 'uncertain' };
}
function canRetryStep(step, ledger) {
  const entries = (Array.isArray(ledger) ? ledger : []).filter(entry => entry.key === actionKey(step));
  const last = entries.at(-1);
  if (isMovementKey(step) || last?.status === 'completed' && last.repeatable === true) return true;
  if (!isReadOnly(step)) return false;
  return last?.status === 'failed' && last.retryable === true &&
    entries.filter(entry => entry.status === 'failed').length < 2;
}
function cleanLedger(value) {
  return (Array.isArray(value) ? value : []).slice(-40).filter(x => x && typeof x.key === 'string' &&
    ['completed','failed','uncertain'].includes(x.status)).map(x => ({
      key: x.key.slice(0,12000), ...(typeof x.resource === 'string' ? { resource:x.resource.slice(0,100) } : {}),
      tool: String(x.tool || '').slice(0,80), status: x.status,
      ...(x.status === 'failed' && x.retryable === true && readOnly.has(x.tool) ? { retryable: true } : {}),
      ...(x.status === 'completed' && x.repeatable === true && repeatableTools.has(x.tool) ? { repeatable: true } : {})
    }));
}
const policy = { actionKey, resourceKey, isReadOnly, assessPlan, ledgerEntry, cleanLedger, canRetryStep };
if (typeof module === 'object' && module.exports) module.exports = policy;
else globalThis.ScoldDecisionPolicy = policy;
})();
