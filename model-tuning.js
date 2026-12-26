'use strict';
// Thinking controls per provider. Current reasoning models count thinking against
// the reply limit, so a short limit without extra room can end before any answer.
const HEADROOM = 4096;
// Models that refused a thinking control in this session are asked without it.
const refused = new Set();

function anthropicTuning(model, effort) {
  const match = /claude-(?:(opus|sonnet|haiku|fable|mythos)-)(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(model);
  if (!match) return null;
  const family = match[1], major = Number(match[2]), minor = Number(match[3] || 0);
  if (major >= 5) {
    // Haiku 5.5 can skip thinking entirely, which is quickest for one-line decisions.
    if (effort === 'none' && family === 'haiku') return { thinks: false, body: { thinking: { type: 'disabled' }, output_config: { effort: 'low' } } };
    return { thinks: true, body: effort ? { output_config: { effort: effort === 'none' ? 'low' : effort } } : {} };
  }
  const supportsEffort = major === 4 && (family === 'opus' && minor >= 5 || family === 'sonnet' && minor >= 6);
  return { thinks: false, body: supportsEffort && effort ? { output_config: { effort: effort === 'none' ? 'low' : effort } } : {} };
}
function geminiTuning(model, effort) {
  const match = /gemini-(\d+)(?:\.(\d+))?/.exec(model);
  if (!match) return null;
  const major = Number(match[1]), minor = Number(match[2] || 0);
  const thinks = major >= 3 || (major === 2 && minor >= 5);
  if (!effort || !['none', 'low'].includes(effort) || !/flash/.test(model)) return { thinks, body: {} };
  if (major < 3) return minor >= 5 ? { thinks: false, body: { thinkingConfig: { thinkingBudget: 0 } } } : { thinks, body: {} };
  return { thinks, body: { thinkingConfig: { thinkingLevel: 'low' } } };
}
function openaiTuning(model, effort) {
  if (!/^(?:gpt-(?:[5-9]|\d{2})|o\d)/.test(model) || /chat/.test(model)) return null;
  return { thinks: true, body: effort ? { reasoning: { effort: effort === 'none' ? 'low' : effort } } : {} };
}
function tuningFor(provider, model, effort, official = true) {
  const name = String(model || '').toLowerCase().replace(/^models\//, '');
  const level = ['none', 'low', 'medium', 'high'].includes(effort) ? effort : null;
  const tuning = provider === 'anthropic' ? anthropicTuning(name, level)
    : provider === 'gemini' ? geminiTuning(name, level)
      : provider === 'openai' && official ? openaiTuning(name, level) : null;
  if (!tuning) return { thinks: false, body: {}, key: '' };
  const key = provider + ':' + name;
  return refused.has(key) ? { thinks: tuning.thinks || !!Object.keys(tuning.body).length, body: {}, key } : { ...tuning, key };
}
const outputLimit = (tuning, limit) => limit && tuning.thinks ? limit + HEADROOM : limit;
const mentionsTuning = message => /effort|thinking|reasoning|output_config/i.test(String(message || ''));

module.exports = { tuningFor, outputLimit, mentionsTuning, refuseTuning: key => key && refused.add(key), HEADROOM };
