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
  return { explicitMemory };
});
