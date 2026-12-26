'use strict';
// Automatic switching between saved providers and their models. Limits are counted
// per model by most services, so each model rests on its own when it is used up.
const backupModels = {
  gemini: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.1-flash-lite'],
  groq: ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b'],
  openai: ['gpt-6-luna'],
  anthropic: ['claude-sonnet-5-6', 'claude-haiku-5-5']
};
const names = { openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', groq: 'Groq', compatible: 'your compatible service', local: 'the local model' };
const label = route => (names[route.provider] || route.provider) + ' · ' + route.model;

class ModelSwitcher {
  constructor({ now = Date.now } = {}) { this.now = now; this.resting = new Map(); }
  // The chosen model first, then its siblings, then other providers with a saved key.
  routes(settings, config, presets, configured = []) {
    const list = [], add = (provider, model, base, mode) => {
      if (model && !list.some(item => item.provider === provider && item.model === model)) list.push({ provider, model, base, mode });
    };
    add(config.provider, config.model, config.base, config.mode);
    const others = [settings.fallbackProvider, 'gemini', 'groq', 'openai', 'anthropic'];
    for (const provider of [...new Set([config.provider, ...others])]) {
      const preset = presets[provider];
      if (!preset || !backupModels[provider]) continue;
      // A custom address may not have these models, and its key belongs to that address.
      if (provider === config.provider ? config.base !== preset.base : !configured.includes(provider)) continue;
      const remembered = provider === config.provider ? '' : settings.providerModels?.[provider];
      for (const model of [remembered, ...backupModels[provider]]) add(provider, model, preset.base, preset.mode);
    }
    const until = route => Math.max(this.resting.get(route.provider) || 0, this.resting.get(route.provider + ':' + route.model) || 0);
    const now = this.now(), ready = list.filter(route => until(route) <= now);
    // When everything rests, try whichever recovers first instead of refusing outright.
    return ready.length ? ready : list.sort((a, b) => until(a) - until(b)).slice(0, 2);
  }
  // Returns true when another route may succeed where this one failed.
  failed(route, error, { image = false } = {}) {
    const message = String(error?.message || ''), status = error?.status || Number(message.match(/HTTP (\d{3})/)?.[1]) || 0;
    if (error?.code === 'MODEL_JSON_INVALID') return false;
    const model = route.provider + ':' + route.model, rest = (key, ms) => this.resting.set(key, this.now() + ms);
    if ([401, 403].includes(status) || status === 400 && /api key/i.test(message)) rest(route.provider, 600000);
    else if (status === 402) rest(route.provider, 600000);
    else if (status === 429) rest(model, Math.min(3600000, Math.max(5000, error.retryAfterMs || 30000)));
    else if (status === 404 || status === 400 && /model.*(?:not found|decommissioned|not supported|does not exist)/i.test(message)) rest(model, 3600000);
    else if ([408, 500, 502, 503, 504, 529].includes(status) || /could not reach|timed out|did not respond/i.test(message)) rest(model, 45000);
    // Models differ in image support and in how long a request they accept.
    else return status === 413 || status === 400 && (image || /too large|token|context/i.test(message)) || /returned no text/i.test(message);
    return true;
  }
}
// Google and Groq say when a used-up limit resets.
function retryAfterMs(response, data) {
  const header = Number(response?.headers?.get?.('retry-after'));
  if (Number.isFinite(header) && header > 0) return header * 1000;
  const detail = Number.parseFloat((Array.isArray(data?.error?.details) ? data.error.details : []).find(item => item?.retryDelay)?.retryDelay);
  return Number.isFinite(detail) && detail > 0 ? detail * 1000 : 0;
}
module.exports = { ModelSwitcher, retryAfterMs, label, backupModels };
