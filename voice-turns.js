(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldVoiceTurns = api;
})(globalThis, function () {
'use strict';
// Local, instant decisions about spoken turns. None of these call a model.
const key = text => String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/[\s.,!?۔।]+/g, ' ').trim();
const filler = /^(?:(?:um+|uh+|er+|hmm+|mm+|mhm|ah+|oh|okay|ok|right|yeah|thanks|thank you|cool|nice|great|good|alright|well|so|you know|اچھا|شکریہ|अच्छा|धन्यवाद)\s?)+$/;
const dangling = /(?:^|\s)(?:and|or|but|then|to|the|a|an|of|for|with|in|on|at|from|by|about|into|that|which|my|your|his|her|their|is|are|because|so|if|when|called|named|titled|saying|اور|کو|میں|کا|और|को|में|का)$/;
const cutOff = /(?:^|\s)(?:um+|uh+|er+|hmm+)$/;
function isFiller(text) { return filler.test(key(text)); }
// How long to wait after a final transcript before treating the request as finished.
function turnDelay(text) {
  const raw = String(text || '').trim(), value = key(raw), count = value ? value.split(' ').length : 0;
  if (dangling.test(value) || cutOff.test(value) || /[,;:—-]$/.test(raw)) return 1900;
  if (/[.!?۔।]$/.test(raw) && count >= 3) return 350;
  if (count <= 2) return 950;
  return count >= 6 ? 600 : 750;
}
function approvalAnswer(text) {
  const value = key(text);
  if (/^(?:yes|yeah|yep|sure|confirm|confirmed|approve|approved|go ahead|do it|send it|delete it|yes (?:please|confirm|go ahead|do it|send it|delete it)|جی ہاں|ہاں|haan|हाँ|हां)$/.test(value)) return 'yes';
  if (/^(?:no|nope|don't|do not|no (?:thanks|thank you|don't|stop|wait)|don't (?:send|delete|do) (?:it|that)|not yet|نہیں|nahi|नहीं)$/.test(value)) return 'no';
  return null;
}
// Notices a person talking over Scold's own voice. The first moments of playback
// measure how loudly the speakers reach the microphone, then a clear, sustained
// rise above both that level and the room noise counts as an interruption.
function createBargeInDetector({ minimum = 0.02, calibrationMs = 450, sustainMs = 200 } = {}) {
  let floor = 0.004, echo = 0, startedAt = null, loudSince = null, fired = false;
  return {
    feed(level, speaking, now) {
      const value = Number.isFinite(level) ? Math.max(0, level) : 0;
      if (!speaking) {
        floor = floor * 0.95 + Math.min(value, 0.05) * 0.05;
        startedAt = loudSince = null; echo = 0; fired = false;
        return false;
      }
      if (startedAt === null) startedAt = now;
      if (now - startedAt < calibrationMs) { echo = Math.max(echo * 0.97, value); return false; }
      if (value > Math.max(minimum, floor * 3, echo * 1.8)) loudSince ??= now;
      else { loudSince = null; echo = echo * 0.98 + value * 0.02; }
      if (fired || loudSince === null || now - loudSince < sustainMs) return false;
      return fired = true;
    }
  };
}
return { isFiller, turnDelay, approvalAnswer, createBargeInDetector };
});
