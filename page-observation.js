'use strict';
// Browser results arrive as "<step>: <JSON>[\nObserved evidence: ...]". Cutting that
// text at a fixed length drops whole sections, such as the links or the controls.
// Shorten each section instead, so every reader still sees part of all of them.
function parsePageObservation(item) {
  const match = String(item || '').match(/^([\s\S]{0,400}?: )(\{[\s\S]*\})(\nObserved evidence: [\s\S]*)?$/);
  if (!match) return null;
  let value;
  try { value = JSON.parse(match[2]); } catch { return null; }
  const page = value.page && typeof value.page === 'object' ? value.page : value;
  if (typeof page.text !== 'string' || typeof page.url !== 'string') return null;
  return { prefix: match[1], value, page, suffix: match[3] || '' };
}
function takeWithin(items, budget) {
  const kept = [];
  for (const item of Array.isArray(items) ? items : []) {
    budget -= JSON.stringify(item).length + 1;
    if (budget < 0) break;
    kept.push(item);
  }
  return kept;
}
// Returns null when the item is not a page result; callers keep their own fallback.
function compactPageObservation(item, limit) {
  const source = String(item || '');
  if (source.length <= limit) return source;
  const parsed = parsePageObservation(source);
  if (!parsed || limit < 400) return null;
  const { prefix, value, page, suffix } = parsed;
  const share = part => Math.floor(limit * part);
  let text = page.text;
  const build = () => {
    const short = { ...page, headings: takeWithin(page.headings, share(.08)), fields: takeWithin(page.fields, share(.14)),
      buttons: takeWithin(page.buttons, share(.1)), text, links: takeWithin(page.links, share(.14)) };
    return prefix + JSON.stringify(value.page ? { ...value, page: short } : short) + suffix;
  };
  let result = build();
  while (result.length > limit && text.length > 40) {
    // Escaped characters take more room in JSON than in the text itself.
    const excess = Math.ceil((result.length - limit) * text.length / JSON.stringify(text).length);
    text = text.slice(0, Math.max(0, text.length - Math.max(20, excess)));
    result = build();
  }
  return result.length <= limit ? result : null;
}
module.exports = { compactPageObservation, parsePageObservation };
