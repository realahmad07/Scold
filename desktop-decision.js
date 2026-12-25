'use strict';
const { parseDecision } = require('./decision-models');

function parseDesktopDecision(raw) {
  const plan = parseDecision(raw);
  if (!plan || !['continue', 'done', 'needs_user', 'handoff', 'wait'].includes(plan.status) ||
      !Array.isArray(plan.actions) || plan.actions.length > 3 ||
      (plan.status !== 'continue' && plan.actions.length) ||
      (plan.status === 'handoff' && (typeof plan.nextApp !== 'string' || !plan.nextApp.trim() || plan.nextApp.length > 100))) throw new Error('Invalid desktop decision.');
  return plan;
}

// Groq can reject a vision JSON generation before returning any content.
// Retry once with plain text JSON instructions and validate before execution.
async function requestDesktopDecision(request, settings, key, instructions, messages, image, signal, recovery = false, taskId = '') {
  let output;
  try {
    output = await request(settings, key, instructions, messages, image, signal, {
      responseFormat: 'json', maxOutputTokens: 512, deadlineMs: 30000, reasoningEffort: recovery ? 'low' : 'none', task: 'desktop-planning', taskId
    });
    parseDesktopDecision(output);
    return output;
  } catch (error) {
    if (signal?.aborted || (error.code !== 'MODEL_JSON_INVALID' && output === undefined)) throw error;
  }
  const repaired = await request(settings, key,
    instructions + '\nReturn one complete JSON object. Include status and an actions array. Use no markdown.',
    messages, image, signal, { maxOutputTokens: 768, deadlineMs: 30000, reasoningEffort: 'low', task: 'desktop-repair', taskId });
  try { parseDesktopDecision(repaired); }
  catch { throw new Error('The model returned an invalid desktop plan. No actions were run.'); }
  return repaired;
}

module.exports = { parseDesktopDecision, requestDesktopDecision };
