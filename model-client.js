const presets = {
  openai: { base: 'https://api.openai.com/v1', mode: 'responses', model: 'gpt-4.1-mini' },
  anthropic: { base: 'https://api.anthropic.com/v1', mode: 'messages', model: 'claude-sonnet-4-5' },
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta', mode: 'generate-content', model: 'gemini-3.8-flash' },
  groq: { base: 'https://api.groq.com/openai/v1', mode: 'chat-completions', model: 'qwen/qwen3.8-27b' },
  compatible: { base: 'https://openrouter.ai/api/v1', mode: 'chat-completions', model: '' },
  local: { base: 'http://127.0.0.1:11434/v1', mode: 'chat-completions', model: '' }
};

const MAX_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 90000;
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

function providerConfig(settings = {}) {
  const provider = Object.hasOwn(presets, settings.provider) ? settings.provider : 'openai';
  const preset = presets[provider];
  const base = ['anthropic', 'gemini'].includes(provider)
    ? preset.base
    : String(settings.apiBase || preset.base).replace(/\/+$/, '').replace(/\/(responses|chat\/completions)$/, '');
  const mode = provider === 'anthropic' ? 'messages'
    : provider === 'gemini' ? 'generate-content'
      : ['groq', 'local', 'compatible'].includes(provider) || settings.apiMode === 'chat-completions'
        ? 'chat-completions' : 'responses';
  return { provider, base, mode, model: String(settings.model || preset.model).trim() };
}

function providerDestination(settings) {
  return new URL(providerConfig(settings).base).host;
}

function retryDelay(response, attempt) {
  const value = response?.headers?.get?.('retry-after');
  if (value) {
    const seconds = Number(value);
    const dateDelay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return Math.min(15000, dateDelay);
  }
  const base = Math.min(8000, 1000 * (2 ** attempt));
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

function formatProviderError(provider, status, data = {}) {
  const message = String(data?.error?.message || data?.message || '').trim();
  const detail = message || 'The provider did not return an explanation.';
  const normalized = detail.toLowerCase();
  const name = provider === 'gemini' ? 'Gemini' : String(provider || 'AI provider');
  if (status === 503 || /currently experiencing high demand|model is overloaded|temporarily overloaded/.test(normalized)) {
    return name + ' is temporarily at capacity (HTTP 503). Scold retried the request, but the provider is still busy. This is a temporary service-capacity issue, not an invalid-API-key error. No desktop actions were run. Retry with a fresh preview in a moment, or choose another available model/provider in Settings.';
  }
  if (status === 429) {
    return name + ' returned HTTP 429 (rate or quota limit). Check the provider usage and rate limits, then retry. No desktop actions were run. Provider message: ' + detail;
  }
  if (status === 401 || status === 403) {
    return name + ' rejected the API key or its permissions (HTTP ' + status + '). Check the key and project access in Settings. ' + detail;
  }
  return detail + ' (HTTP ' + status + ').';
}

function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Request cancelled.'));
    const timer = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener('abort', aborted);
      resolve();
    }
    function aborted() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', aborted);
      reject(new Error('Request cancelled.'));
    }
    signal?.addEventListener('abort', aborted, { once: true });
  });
}

function modelFetch(endpoint, options) {
  // Electron's network stack uses the Windows system proxy and reuses its session.
  if (process.versions.electron && process.type === 'browser') {
    const { app, net } = require('electron');
    if (app?.isReady() && net?.fetch) return net.fetch(endpoint, { ...options, credentials: 'omit' });
  }
  return globalThis.fetch(endpoint, options);
}

async function fetchWithRetry(endpoint, options, signal) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (signal?.aborted) throw new Error('Request cancelled.');
    const controller = new AbortController();
    const forwardAbort = () => controller.abort();
    signal?.addEventListener('abort', forwardAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    try {
      const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      const response = await modelFetch(endpoint, { ...options, signal: requestSignal });
      if (response.ok || !RETRYABLE_STATUS.has(response.status) || attempt === MAX_RETRIES) return response;
      const delay = retryDelay(response, attempt);
      try { await response.body?.cancel(); } catch {}
      await abortableDelay(delay, signal);
    } catch (error) {
      if (signal?.aborted) throw new Error('Request cancelled.');
      if (timedOut && attempt === MAX_RETRIES) {
        throw new Error('The model provider timed out after 90 seconds. Retry the task or switch providers.');
      }
      if (!timedOut && attempt === MAX_RETRIES) {
        throw new Error('Could not reach the model provider: ' + (error.message || 'network error'));
      }
      await abortableDelay(Math.min(8000, 1000 * (2 ** attempt)), signal);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', forwardAbort);
    }
  }
  throw new Error('The model provider could not complete the request.');
}

async function requestModelCore(settings, key, instructions, messages, image = null, signal = null, options = {}) {
  const { provider, base, mode, model } = providerConfig(settings);
  if (!model) throw new Error('Choose a model in Settings first.');
  if (provider !== 'local' && !key) throw new Error('Add an API key for the selected provider in Settings.');
  const root = base.endsWith('/v1') ? base : `${base}/v1`;
  const headers = { 'Content-Type': 'application/json' };
  const maxOutput = Number.isInteger(options.maxOutputTokens) && options.maxOutputTokens > 0 ? options.maxOutputTokens : null;
  let endpoint, body;
  const turns = [];
  for (const item of messages) {
    const role = item.role === 'assistant' ? 'assistant' : 'user';
    const content = String(item.content || '');
    if (!turns.length && role === 'assistant') continue;
    if (turns.at(-1)?.role === role) turns.at(-1).content += `\n\n${content}`;
    else turns.push({ role, content });
  }
  if (!turns.length || turns.at(-1).role !== 'user') throw new Error('A user request is required.');
  const match = image && String(image).match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s);
  if (image && !match) throw new Error('The window preview has an unsupported image format.');
  if (provider === 'anthropic') {
    endpoint = `${base}/messages`;
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    const converted = turns.map(item => ({ role: item.role, content: item.content }));
    if (match) {
      const last = converted.at(-1);
      last.content = [{ type: 'text', text: last.content }, { type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } }];
    }
    body = { model, max_tokens: maxOutput || 4096, system: instructions, messages: converted };
  } else if (provider === 'gemini') {
    endpoint = `${base}/models/${encodeURIComponent(model.replace(/^models\//, ''))}:generateContent`;
    headers['x-goog-api-key'] = key;
    const contents = turns.map(item => ({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: item.content }] }));
    if (match) contents.at(-1).parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    body = { systemInstruction: { parts: [{ text: instructions }] }, contents };
    if (options.responseFormat === 'json' || maxOutput) body.generationConfig = {
      ...(options.responseFormat === 'json' ? { responseMimeType: 'application/json' } : {}),
      ...(maxOutput ? { maxOutputTokens: maxOutput } : {})
    };
  } else {
    endpoint = mode === 'responses' ? `${root}/responses` : `${root}/chat/completions`;
    if (key) headers.Authorization = `Bearer ${key}`;
    const converted = turns.map(item => ({ ...item }));
    if (match) {
      const last = converted.at(-1);
      last.content = mode === 'responses'
        ? [{ type: 'input_text', text: last.content }, { type: 'input_image', image_url: image }]
        : [{ type: 'text', text: last.content }, { type: 'image_url', image_url: { url: image } }];
    }
    body = mode === 'responses'
      ? { model, instructions, input: converted }
      : { model, messages: [{ role: 'system', content: instructions }, ...converted] };
    if (maxOutput) body[mode === 'responses' ? 'max_output_tokens' : 'max_tokens'] = maxOutput;
  }

  const response = await fetchWithRetry(endpoint, { method: 'POST', headers, body: JSON.stringify(body) }, signal);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(formatProviderError(provider, response.status, data));
  const output = data.output_text || data.choices?.[0]?.message?.content ||
    (data.content || []).filter(item => item.type === 'text').map(item => item.text).join('\n') ||
    (data.candidates?.[0]?.content?.parts || []).filter(item => !item.thought).map(item => item.text || '').join('\n') ||
    (data.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n');
  if (!output) throw new Error('The model returned no text. Check the model and its input capabilities.');
  return output;
}

async function requestModel(settings, key, instructions, messages, image = null, signal = null, options = {}) {
  const deadline = Number(options.deadlineMs);
  if (!Number.isFinite(deadline) || deadline <= 0) return requestModelCore(settings, key, instructions, messages, image, signal, options);
  if (signal?.aborted) throw new Error('Request cancelled.');
  const controller = new AbortController();
  let expired = false;
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      controller.abort();
      reject(new Error('The model did not respond within ' + Math.round(deadline / 1000) + ' seconds. Retry or choose another model in Settings.'));
    }, deadline);
  });
  try {
    return await Promise.race([requestModelCore(settings, key, instructions, messages, image, controller.signal, options), timeout]);
  } catch (error) {
    if (expired) throw new Error('The model did not respond within ' + Math.round(deadline / 1000) + ' seconds. Retry or choose another model in Settings.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

module.exports = { presets, providerConfig, providerDestination, requestModel, formatProviderError, MAX_RETRIES, REQUEST_TIMEOUT_MS };
