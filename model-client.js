const presets = {
  openai: { base: 'https://api.openai.com/v1', mode: 'responses', model: 'gpt-4.1-mini' },
  anthropic: { base: 'https://api.anthropic.com/v1', mode: 'messages', model: 'claude-sonnet-4-5' },
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta', mode: 'generate-content', model: 'gemini-2.5-flash' },
  compatible: { base: 'https://openrouter.ai/api/v1', mode: 'chat-completions', model: '' },
  local: { base: 'http://127.0.0.1:11434/v1', mode: 'chat-completions', model: '' }
};

function providerConfig(settings) {
  const provider = Object.hasOwn(presets, settings.provider) ? settings.provider : 'openai';
  const preset = presets[provider];
  const base = ['anthropic', 'gemini'].includes(provider) ? preset.base : String(settings.apiBase || preset.base).replace(/\/+$/, '').replace(/\/(responses|chat\/completions)$/, '');
  const mode = provider === 'anthropic' ? 'messages' : provider === 'gemini' ? 'generate-content' : settings.apiMode === 'chat-completions' || provider === 'local' || provider === 'compatible' ? 'chat-completions' : 'responses';
  return { provider, base, mode, model: String(settings.model || preset.model).trim() };
}

function providerDestination(settings) {
  return new URL(providerConfig(settings).base).host;
}

async function requestModel(settings, key, instructions, messages, image = null) {
  const { provider, base, mode, model } = providerConfig(settings);
  if (!model) throw new Error('Choose a model in Settings first.');
  if (provider !== 'local' && !key) throw new Error('Add an API key for the selected provider in Settings.');
  const root = base.endsWith('/v1') ? base : `${base}/v1`;
  const headers = { 'Content-Type': 'application/json' };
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
    if (match) { const last = converted.at(-1); last.content = [{ type: 'text', text: last.content }, { type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } }]; }
    body = { model, max_tokens: 4096, system: instructions, messages: converted };
  } else if (provider === 'gemini') {
    endpoint = `${base}/models/${encodeURIComponent(model.replace(/^models\//, ''))}:generateContent`;
    headers['x-goog-api-key'] = key;
    const contents = turns.map(item => ({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: item.content }] }));
    if (match) contents.at(-1).parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    body = { systemInstruction: { parts: [{ text: instructions }] }, contents };
  } else {
    endpoint = mode === 'responses' ? `${root}/responses` : `${root}/chat/completions`;
    if (key) headers.Authorization = `Bearer ${key}`;
    const converted = turns.map(item => ({ ...item }));
    if (match) {
      const last = converted.at(-1);
      last.content = mode === 'responses' ? [{ type: 'input_text', text: last.content }, { type: 'input_image', image_url: image }] : [{ type: 'text', text: last.content }, { type: 'image_url', image_url: { url: image } }];
    }
    body = mode === 'responses' ? { model, instructions, input: converted } : { model, messages: [{ role: 'system', content: instructions }, ...converted] };
  }
  const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Model request failed (${response.status}).`);
  const output = data.output_text || data.choices?.[0]?.message?.content ||
    (data.content || []).filter(item => item.type === 'text').map(item => item.text).join('\n') ||
    (data.candidates?.[0]?.content?.parts || []).filter(item => !item.thought).map(item => item.text || '').join('\n') ||
    (data.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n');
  if (!output) throw new Error('The model returned no text. Check the model and its input capabilities.');
  return output;
}

module.exports = { presets, providerConfig, providerDestination, requestModel };
