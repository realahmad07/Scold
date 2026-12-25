'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldSuggestions = api;
})(globalThis, function () {
  const sources = {
    gmail: { query: 'is:unread', key: 'messages', goal: 'Review my unread Gmail messages and suggest replies.' },
    gcalendar: { key: 'items', goal: 'Review my upcoming Google Calendar events and help me prepare.' },
    gdrive: { key: 'files', goal: 'Review my recent Google Drive files and suggest useful follow-up work.' },
    outlook: { key: 'value', goal: 'Review my recent Outlook messages and suggest follow-up work.' },
    onedrive: { key: 'value', goal: 'Review my recent OneDrive files and suggest follow-up work.' }
  };
  function makeSuggestion(name, raw) {
    const source = sources[name];
    if (!source) return null;
    let data; try { data = JSON.parse(raw); } catch { return null; }
    const items = Array.isArray(data?.[source.key]) ? data[source.key] : [];
    const fingerprint = items.map(item => String(item.id || '') + ':' + String(item.modifiedTime || item.lastModifiedDateTime || '')).sort().join('|').slice(0, 2000);
    return items.length ? { id: 'activity-' + name, text: name + ' has ' + items.length + ' recent item(s).', prompt: source.goal, fingerprint } : null;
  }
  return { sources, makeSuggestion };
});
