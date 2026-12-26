'use strict';
function clock(type, now) {
  return { type: 'reply', text: type === 'time'
    ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(now)
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(now) };
}
function parseLocalCommand(input, now = new Date()) {
  const text = String(input || '').trim();
  if (/^\/local\s+time$/i.test(text)) return clock('time', now);
  if (/^\/local\s+date$/i.test(text)) return clock('date', now);
  if (/^\/local\s+clipboard$/i.test(text)) return { type: 'clipboard' };
  const open = text.match(/^\/local\s+open\s+(.{1,100})$/i);
  if (open) return { type: 'open', name: open[1].trim() };
  if (/^\/local\s+help$/i.test(text)) return { type: 'reply', text: 'Local commands: /local time, /local date, /local clipboard, /local open APP. ' +
    'These also run without a model: “open Calculator”, “go to example.com”, “scroll down”, “press Escape”, “pause the video”, “what time is it”.' };
  return null;
}
// Plain requests with one obvious meaning. Anything else, and anything that
// fails here, goes to the planner. Nothing on this list sends, deletes or buys.
const bareDomain = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|app|ai|edu|gov|co|pk|uk|in|us|ca|de|fr|info|tv|me)(?:\/[^\s]*)?)$/i;
const notAnApp = /\b(?:files?|folders?|documents?|emails?|inbox|messages?|tabs?|meetings?|links?|page|website|site|latest|last|first|my|this|that|it|them|settings? for|and|then|with|in|on|to|for|from|new|up|a|an)\b/i;
function parseInstantCommand(input, { previous = null, now = new Date() } = {}) {
  const text = String(input || '').trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  if (!text || text.length > 160 || text.startsWith('/')) return null;
  const value = text.replace(/^(?:(?:hey |ok |okay )?(?:scold|fluffy),? )?(?:please |can you |could you |now )*/i, '').replace(/ (?:please|now|for me)$/i, '');
  const lower = value.toLowerCase();
  if (/^(?:what time is it|what's the time|what is the time|tell me the time)$/.test(lower)) return clock('time', now);
  if (/^(?:what(?:'s| is) (?:the date|today's date|the date today)|what day is it(?: today)?)$/.test(lower)) return clock('date', now);
  if (previous?.type === 'browser' && previous.repeatable && /^(?:again|more|a (?:little|bit) more|keep going|once more|do (?:it|that) again)$/.test(lower)) return previous;
  const browser = (payload, label, repeatable = false) => ({ type: 'browser', payload, label, ...(repeatable ? { repeatable } : {}) });
  let match = lower.match(/^(?:scroll|page)(?: the page)? (up|down)(?: (?:a (?:little|bit)|the page))?$/);
  if (match) return browser({ type: 'scroll', direction: match[1] }, 'Scrolled ' + match[1] + '.', true);
  match = lower.match(/^(?:scroll|go|jump) (?:all the way )?(?:to )?(?:the )?(top|bottom)(?: of the page)?$/);
  if (match) return browser({ type: 'scroll', direction: match[1] }, 'Moved to the ' + match[1] + '.');
  if (/^(?:pause|stop)(?: the)? (?:video|music|song|media|playback)$/.test(lower)) return browser({ type: 'media', action: 'pause' }, 'Paused.');
  if (/^(?:resume|continue|unpause|play)(?: the)? (?:video|music|song|media|playback)$/.test(lower)) return browser({ type: 'media', action: 'play' }, 'Playing.');
  if (/^press (?:the )?esc(?:ape)?(?: key)?$/.test(lower)) return browser({ type: 'key', key: 'Escape' }, 'Pressed Escape.');
  match = value.match(/^(?:open|go to|visit|navigate to|take me to) (\S+)$/i);
  const domain = match && match[1].match(bareDomain);
  if (domain) return browser({ type: 'navigate', url: 'https://' + domain[1] }, 'Opened ' + domain[1] + '.');
  match = value.match(/^(?:open|launch|start) (?:the )?([\p{L}\p{N}][\p{L}\p{N} .+&-]{1,38}?)(?: app)?$/iu);
  if (match && match[1].split(' ').length <= 3 && !notAnApp.test(match[1])) return { type: 'open', name: match[1].trim() };
  return null;
}
const commands = { parseLocalCommand, parseInstantCommand };
if (typeof module === 'object' && module.exports) module.exports = commands;
else globalThis.ScoldLocalCommands = commands;
