'use strict';
// Decode server-sent events across arbitrary network chunk boundaries.
async function readModelStream(body, onDelta, onUsage) {
  const reader = body.getReader(), decoder = new TextDecoder();
  let buffer = '', result = '', geminiUsage = null;
  function line(value) {
    if (!value.startsWith('data:')) return;
    const data = value.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let event;
    try { event = JSON.parse(data); } catch { return; }
    if (event.error) {
      const error = new Error('The model stream failed.');
      const code = String(event.error.code || event.error.type || '');
      const status = Number(event.error.status || event.error.status_code || code);
      error.code = /json.*valid|valid.*json/i.test(code) ? 'MODEL_JSON_INVALID'
        : status === 429 || /rate.limit|quota/i.test(code) ? 'MODEL_STREAM_RATE_LIMIT'
          : status === 401 || status === 403 || /auth/i.test(code) ? 'MODEL_STREAM_AUTH'
            : 'MODEL_STREAM_ERROR';
      throw error;
    }
    if (event.type === 'message_start' && event.message?.usage) {
      const { output_tokens: _early, ...usage } = event.message.usage;
      onUsage?.({ usage }); return;
    }
    if (event.type === 'message_delta') { if (event.usage) onUsage?.({ usage: { output_tokens: event.usage.output_tokens } }); return; }
    // Gemini repeats running totals, so only the last one counts.
    if (event.usageMetadata) geminiUsage = { usageMetadata: event.usageMetadata };
    if (event.type === 'response.completed' && event.response?.usage) onUsage?.({ usage: event.response.usage });
    else if (event.usage || event.x_groq?.usage) onUsage?.(event.x_groq?.usage ? { usage: event.x_groq.usage } : event);
    const delta = event.choices?.[0]?.delta?.content || (event.type === 'response.output_text.delta' ? event.delta : '') ||
      (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' ? event.delta.text : '') ||
      (event.candidates?.[0]?.content?.parts || []).filter(part => !part.thought).map(part => part.text || '').join('') || '';
    if (typeof delta === 'string' && delta) { result += delta; onDelta?.(delta, result); }
  }
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = buffer.split(/\r?\n/); buffer = lines.pop() || '';
      for (const value of lines) line(value);
      if (done) break;
    }
    if (buffer) line(buffer);
    if (!result) {
      const error = new Error('The model stream returned no text.');
      error.code = 'MODEL_STREAM_ERROR';
      throw error;
    }
    if (geminiUsage) onUsage?.(geminiUsage);
    return result;
  } finally { reader.releaseLock(); }
}
function partialChatReply(raw) {
  if (!/"route"\s*:\s*"chat"/.test(raw)) return '';
  const match = /"reply"\s*:\s*"/.exec(raw);
  if (!match) return '';
  const rest = raw.slice(match.index + match[0].length);
  let escaped = false, end = 0;
  for (; end < rest.length; end++) {
    if (!escaped && rest[end] === '"') break;
    if (!escaped && rest[end] === '\\') escaped = true; else escaped = false;
  }
  let value = rest.slice(0, end);
  while (value.length) {
    try { return JSON.parse('"' + value + '"'); } catch { value = value.slice(0, -1); }
  }
  return '';
}
// Tool steps whose JSON object is already complete in a partly written plan.
function completedSteps(raw) {
  const text = String(raw || ''), start = /"steps"\s*:\s*\[/.exec(text), steps = [];
  if (!start) return steps;
  let depth = 0, from = -1, quoted = false, escaped = false;
  for (let i = start.index + start[0].length; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') quoted = false; continue; }
    if (ch === '"') quoted = true;
    else if (ch === '{') { if (!depth++) from = i; }
    else if (ch === '}') { if (!--depth) { try { steps.push(JSON.parse(text.slice(from, i + 1))); } catch { return steps; } } }
    else if (ch === ']' && !depth) break;
  }
  return steps;
}
module.exports = { readModelStream, partialChatReply, completedSteps };
