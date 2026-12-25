'use strict';
function parseLocalCommand(input, now = new Date()) {
  const text = String(input || '').trim();
  if (/^\/local\s+time$/i.test(text)) return { type: 'reply', text: new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(now) };
  if (/^\/local\s+date$/i.test(text)) return { type: 'reply', text: new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(now) };
  if (/^\/local\s+clipboard$/i.test(text)) return { type: 'clipboard' };
  const open = text.match(/^\/local\s+open\s+(.{1,100})$/i);
  if (open) return { type: 'open', name: open[1].trim() };
  if (/^\/local\s+help$/i.test(text)) return { type: 'reply', text: 'Local commands: /local time, /local date, /local clipboard, /local open APP.' };
  return null;
}
if (typeof module === 'object' && module.exports) module.exports = { parseLocalCommand };
else globalThis.ScoldLocalCommands = { parseLocalCommand };
