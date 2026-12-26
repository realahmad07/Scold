'use strict';
const { parseDecision, roleSettings } = require('./decision-models');
const { batchAllowed } = require('./desktop-actions');

function parseDesktopDecision(raw) {
  const plan = parseDecision(raw);
  if (!plan || !['continue', 'done', 'needs_user', 'handoff', 'wait'].includes(plan.status) ||
      !Array.isArray(plan.actions) || !batchAllowed(plan.actions) ||
      (plan.status !== 'continue' && plan.actions.length) ||
      (plan.status === 'handoff' && (typeof plan.nextApp !== 'string' || !plan.nextApp.trim() || plan.nextApp.length > 100))) throw new Error('Invalid desktop decision.');
  return plan;
}

// Groq can reject a vision JSON generation before returning any content.
// Retry once with plain text JSON instructions and validate before execution.
// Routine steps use the main model with little thinking. Steps after a problem, and
// steps the model is unsure about, use the complex-task model with more thinking.
async function requestDesktopDecision(request, settings, key, instructions, messages, image, signal, recovery = false, taskId = '') {
  let output;
  const ask = (chosen, careful) => request(chosen, key, instructions, messages, image, signal, {
    responseFormat: 'json', maxOutputTokens: 768, deadlineMs: 30000,
    reasoningEffort: !careful ? 'none' : settings.provider === 'groq' ? 'low' : 'medium', task: 'desktop-planning', taskId
  });
  const askCarefully = async () => {
    const deep = roleSettings(settings, 'deep');
    if (deep === settings) return ask(settings, true);
    // The complex-task model may be unavailable or unable to read images.
    try { const raw = await ask(deep, true); parseDesktopDecision(raw); return raw; }
    catch (error) { if (signal?.aborted) throw error; return ask(settings, true); }
  };
  try {
    output = recovery ? await askCarefully() : await ask(settings, false);
    const plan = parseDesktopDecision(output);
    if (!recovery && plan.status === 'continue' && plan.confidence === 'low') {
      try { const second = await askCarefully(); parseDesktopDecision(second); return second; }
      catch (error) { if (signal?.aborted) throw error; }
    }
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
