'use strict';
function outcomeEvidence(tool, result) {
  let value = result;
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { return null; } }
  if (!value || typeof value !== 'object') return null;
  if (tool === 'browser_youtube_play' || tool === 'browser_media' && value.action === 'play') {
    return value.playback?.verified === true || value.verified === true ? 'Playback time advanced.' : null;
  }
  if (['browser_search', 'browser_navigate', 'browser_read_page'].includes(tool) && value.url && (value.title || value.text)) {
    return 'Observed page: ' + String(value.title || value.url).slice(0, 160) + ' · ' + String(value.url).slice(0, 500);
  }
  if (tool === 'open_app' && value.opened) return 'Application launch requested: ' + String(value.opened).slice(0, 100);
  if (tool === 'write_clipboard' && Number(value.characters) > 0) return 'Clipboard write returned a character count.';
  return null;
}
if (typeof module === 'object' && module.exports) module.exports = { outcomeEvidence };
else globalThis.ScoldEvidence = { outcomeEvidence };
