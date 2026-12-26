'use strict';
// Direct results prove a single action only. Compound goals still need verification.
function canFinishDirect(goal, tool) {
  const text = String(goal || '').trim();
  if (/\b(?:and then|then|after that|also)\b|[;\n]|\b(?:and|to)\s+(?:send|save|export|upload|email|research|compare|verify|check|open|create|write|draft|update|share|print|download|publish|read|pause|summari[sz]e)\b/i.test(text)) return false;
  if (/\band\s+(?:an?\s+)?(?:document|report|spreadsheet|workbook|presentation|slide deck|letter|brief)\b|\b(?:in|into|to|under|on)\s+(?:(?:my|the|a|an)\s+)?(?:[\w-]+\s+){0,3}(?:folder|drive|directory|word|excel|powerpoint)\b/i.test(text)) return false;
  if (tool === 'create_artifact') return /^(?:please\s+)?(?:create|make|write|prepare|build|draft)\s+(?:me\s+)?(?:an?\s+)?(?:editable\s+)?(?:word\s+|excel\s+|powerpoint\s+)?(?:document|report|spreadsheet|workbook|presentation|slide deck|letter|brief|outline|notes)\b/i.test(text);
  if (tool === 'browser_youtube_play' || tool === 'browser_media') return /^(?:please\s+)?(?:play|resume)\b/i.test(text);
  if (tool === 'open_meeting') return /^(?:please\s+)?(?:open|launch)\b/i.test(text);
  return false;
}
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
if (typeof module === 'object' && module.exports) module.exports = { outcomeEvidence, canFinishDirect };
else globalThis.ScoldEvidence = { outcomeEvidence, canFinishDirect };
