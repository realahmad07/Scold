'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldMemory = api;
})(globalThis, function () {
  function explicitMemory(text) {
    const input = String(text || '').trim();
    const correction = input.match(/^correction:\s*(.{3,600})$/is);
    if (correction) return { kind: 'correction', text: correction[1].trim() };
    const preference = input.match(/^(?:please\s+)?remember\s+(?:that\s+)?(.{3,600})$/is);
    if (preference) return { kind: 'preference', text: preference[1].trim() };
    const prefer = input.match(/^I prefer\s+(.{3,600})$/is);
    return prefer ? { kind: 'preference', text: 'User prefers ' + prefer[1].trim() } : null;
  }
  const kinds = ['note', 'preference', 'correction', 'workflow', 'project', 'folder', 'format', 'application', 'fact'];
  const scopes = ['global', 'topic', 'project', 'application', 'folder'];
  function memoryFields(item) {
    const text = typeof item?.text === 'string' ? item.text.trim().slice(0, 600) : '';
    if (!text) throw Error('Enter a memory.');
    const kind = kinds.includes(item.kind) ? item.kind : 'note';
    const scope = scopes.includes(item.scope) ? item.scope : kind === 'preference' ? 'global' : 'topic';
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 160) : '';
    if (['project', 'application', 'folder'].includes(scope) && !label) throw Error('Enter a name for this memory scope.');
    return { text, kind, scope, label: ['global', 'topic'].includes(scope) ? '' : label, enabled: item.enabled !== false };
  }
  function retentionDays(value) {
    const days = Number(value);
    return Number.isInteger(days) && days >= 0 && days <= 3650 ? days : 0;
  }
  function expiredMemory(item, days, now = Date.now()) {
    const limit = retentionDays(days);
    return limit > 0 && Number.isFinite(item?.updatedAt) && item.updatedAt > 0 &&
      now - item.updatedAt >= limit * 86400000;
  }
  function tokens(text) {
    const stop = new Set('the and for with from this that have what when where into about please make create open find show use my your our can could would should want need file files app task work'.split(' '));
    return new Set((String(text || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])
      .filter(word => !stop.has(word)).map(word => word.length > 5 ? word.replace(/(?:ing|ed|s)$/, '') : word));
  }
  function relevantMemories(rows, request, days = 0, now = Date.now()) {
    const query = tokens(request);
    const phrase = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const queryPhrase = ' ' + phrase(request) + ' ';
    return (Array.isArray(rows) ? rows : []).filter(row => row.enabled !== false && !expiredMemory(row, days, now))
      .map(row => {
        const scope = scopes.includes(row.scope) ? row.scope : row.kind === 'preference' ? 'global' : 'topic';
        const label = phrase(row.label), words = tokens(row.text);
        const matches = set => [...set].filter(word => query.has(word)).length;
        const labelMatch = Boolean(label && queryPhrase.includes(' ' + label + ' ')), textMatch = matches(words);
        const score = scope === 'global' ? 1 : ['project', 'application', 'folder'].includes(scope)
          ? (labelMatch ? 3 + textMatch : 0) : textMatch;
        return { row, score };
      }).filter(entry => entry.score > 0).sort((a, b) => b.score - a.score || (b.row.updatedAt || 0) - (a.row.updatedAt || 0))
      .slice(0, 15).map(entry => entry.row);
  }
  return { explicitMemory, memoryFields, retentionDays, expiredMemory, relevantMemories, kinds, scopes };
});
